import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";

// A stand-in for the speech provider. It records what it was sent.
const KEY = "sk-secret-test-key";
let seen: { url?: string; auth?: string; form: FormData }[] = [];
let reply: { status: number; body: string } | null = null; // null: never answers
const provider = createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk);
  const form = await new Response(Buffer.concat(chunks), { headers: { "Content-Type": req.headers["content-type"]! } }).formData();
  seen.push({ url: req.url, auth: req.headers.authorization, form });
  if (reply) res.writeHead(reply.status, { "Content-Type": "application/json" }).end(reply.body);
});
await new Promise<void>((resolve) => provider.listen(0, resolve));
after(() => { provider.closeAllConnections(); provider.close(); });

process.env.PGLITE_DIR = "memory://";
process.env.DATABASE_URL = "";
delete process.env.STT_MODEL;
const { createUser, createToken } = await import("../lib/auth.ts");
const { transcribe } = await import("../lib/voice.ts");
const { POST } = await import("../app/api/voice/route.ts");
const { createVoice, speechParts } = await import("../app/voice/useVoice.ts");

const logged: string[] = [];
console.error = (...args: unknown[]) => { logged.push(args.map(String).join(" ")); };

let token = "", n = 0;
beforeEach(async () => {
  // a new user each time, so the rate limit of one test does not reach the next
  token = await createToken(await createUser(`v${++n}@test.dev`, "test-password-1", { diet: "veg" }));
  process.env.STT_API_KEY = KEY;
  process.env.STT_BASE_URL = `http://127.0.0.1:${(provider.address() as any).port}/v1`;
  seen = [];
  logged.length = 0;
  reply = { status: 200, body: JSON.stringify({ text: " do paneer tikka, no peanuts " }) };
});

const clip = (type = "audio/webm;codecs=opus", size = 2000) => new File([new Uint8Array(size)], "recording", { type });
async function send(audio: File | null, headers: Record<string, string> = { Authorization: `Bearer ${token}` }) {
  const form = new FormData();
  if (audio) form.append("audio", audio);
  const response = await POST(new Request("http://localhost/api/voice", { method: "POST", body: form, headers }));
  return { status: response.status, body: await response.json() as any };
}

test("sends the documented fields and returns only what was said", async () => {
  assert.deepEqual(await send(clip()), { status: 200, body: { text: "do paneer tikka, no peanuts" } });
  const [{ url, auth, form }] = seen;
  assert.equal(url, "/v1/audio/transcriptions");
  assert.equal(auth, `Bearer ${KEY}`);
  assert.equal(form.get("model"), "gpt-transcribe");
  assert.deepEqual(form.getAll("languages[]"), ["en", "hi"]);
  assert.equal(form.has("language"), false);
  const file = form.get("file") as File;
  assert.equal(file.name, "audio.webm");
  assert.equal(file.size, 2000);
  const keywords = form.getAll("keywords[]") as string[];
  assert.ok(keywords.includes("biryani"));
  assert.ok(keywords.every((k) => !/[<>\r\n]/.test(k)));
});

test("accepts every recorder format and refuses others before calling the provider", async () => {
  for (const type of ["audio/mp4", "audio/ogg;codecs=opus", "audio/wav"]) assert.equal((await send(clip(type))).status, 200, type);
  seen = [];
  const wrong = await send(clip("image/png"));
  assert.deepEqual([wrong.status, wrong.body.code], [415, "UNSUPPORTED_AUDIO"]);
  assert.equal((await send(clip("audio/webm", 0))).body.code, "EMPTY_AUDIO");
  assert.equal((await send(null)).body.code, "NO_AUDIO");
  assert.equal(seen.length, 0);
});

test("refuses oversized audio, just over and far over the limit", async () => {
  for (const size of [10 * 1024 * 1024 + 1, 12 * 1024 * 1024]) {
    const { status, body } = await send(clip("audio/webm", size));
    assert.deepEqual([status, body.code], [413, "AUDIO_TOO_LARGE"]);
  }
  assert.equal(seen.length, 0);
});

test("needs a signed-in user", async () => {
  assert.equal((await send(clip(), {})).status, 401);
  assert.equal(seen.length, 0);
});

test("says so when no key is set", async () => {
  delete process.env.STT_API_KEY;
  const { status, body } = await send(clip());
  assert.deepEqual([status, body.code], [503, "VOICE_NOT_CONFIGURED"]);
});

test("a provider failure leaks nothing to the client or the log", async () => {
  for (const [status, body] of [[401, `{"error":{"message":"Incorrect API key ${KEY}"}}`], [200, `oops ${KEY}`], [200, "{}"]] as const) {
    reply = { status, body };
    const result = await send(clip());
    assert.deepEqual([result.status, result.body.code], [502, "VOICE_FAILED"]);
    assert.doesNotMatch(JSON.stringify(result.body) + logged.join(), /sk-|Incorrect|oops/);
  }
  process.env.STT_API_KEY = "sk-bad\nkey"; // fetch quotes an invalid header value in its error
  assert.equal((await send(clip())).status, 502);
  assert.doesNotMatch(logged.join(), /sk-/);
});

test("gives up on a provider that never answers", async () => {
  reply = null;
  await assert.rejects(transcribe(clip(), 100), { status: 504, code: "VOICE_TIMEOUT" });
});

test("allows 15 requests a minute", async () => {
  for (let i = 0; i < 15; i++) assert.equal((await send(clip())).status, 200);
  assert.equal((await send(clip())).status, 429);
});

test("reads replies as plain sentences and keeps prices whole", () => {
  assert.deepEqual(speechParts("## Cart\n- **Paneer Tikka** x 2: ₹249.50. Add [more](https://x.y)?\n\nक्या यह ठीक है?"),
    ["Cart", "Paneer Tikka x 2: ₹249.50.", "Add more?", "क्या यह ठीक है?"]);
  assert.deepEqual(speechParts("| Dish | Price |\n|---|---|\n| Idli | ₹80 |"), ["Dish, Price", "Idli, ₹80"]);
});

// The browser side, with fake browser objects.
function fakeBrowser(answer: () => Response) {
  const log = { opened: 0, live: 0, states: [] as string[], errors: [] as (string | null)[], heard: [] as string[], canListen: true };
  const globals = globalThis as any;
  Object.defineProperty(globals, "navigator", { configurable: true, value: { mediaDevices: { getUserMedia: async () => {
    log.opened++; log.live++;
    return { getTracks: () => [{ stop: () => { log.live--; } }] };
  } } } });
  globals.MediaRecorder = class {
    state = "inactive"; mimeType = "audio/webm"; ondataavailable: any; onstop: any;
    start() { this.state = "recording"; }
    stop() { this.state = "inactive"; queueMicrotask(() => { this.ondataavailable({ data: new Blob(["sound"]) }); this.onstop(); }); }
  };
  const realFetch = globals.fetch;
  globals.fetch = async () => answer();
  const voice = createVoice({
    setState: (s) => log.states.push(s), setLevel() {}, setError: (e) => log.errors.push(e),
    setCanListen: (can) => { log.canListen = can; }, onTranscript: (text) => log.heard.push(text),
  });
  return { log, voice, restore: () => { voice.dispose(); globals.fetch = realFetch; } };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

test("records once on a double tap, delivers the text once and frees the microphone", async () => {
  const { log, voice, restore } = fakeBrowser(() => Response.json({ text: "ek masala dosa" }));
  voice.start(); voice.start();
  await settle();
  assert.deepEqual([log.opened, log.live, log.states.at(-1)], [1, 1, "listening"]);
  voice.stop(); voice.stop();
  await settle();
  assert.deepEqual([log.heard, log.live, log.states.at(-1)], [["ek masala dosa"], 0, "idle"]);
  restore();
});

test("frees the microphone when unmounted, even while it is still opening", async () => {
  for (const wait of [false, true]) {
    const { log, voice, restore } = fakeBrowser(() => Response.json({ text: "late" }));
    voice.start();
    if (wait) await settle();
    voice.dispose();
    await settle();
    assert.deepEqual([log.opened, log.live, log.heard], [1, 0, []]);
    restore();
  }
});

test("explains a blocked microphone", async () => {
  const { log, voice, restore } = fakeBrowser(() => Response.json({}));
  (navigator as any).mediaDevices.getUserMedia = async () => { throw new DOMException("x", "NotAllowedError"); };
  voice.start();
  await settle();
  assert.match(log.errors.at(-1)!, /blocked/);
  assert.equal(log.states.at(-1), "idle");
  restore();
});

test("switches to browser recognition when the server has no key", async () => {
  const { log, voice, restore } = fakeBrowser(() => Response.json({ code: "VOICE_NOT_CONFIGURED" }, { status: 503 }));
  let lang = "";
  (globalThis as any).webkitSpeechRecognition = class {
    lang = ""; onstart: any; onresult: any; onend: any;
    start() { lang = this.lang; queueMicrotask(() => this.onstart()); }
    stop() { queueMicrotask(() => { this.onresult({ results: [[{ transcript: "two idli" }]] }); this.onend(); }); }
    abort() {}
  };
  voice.start(); await settle(); voice.stop(); await settle();
  assert.match(log.errors.at(-1)!, /tap the mic again/i);
  voice.start(); await settle(); voice.stop(); await settle();
  assert.deepEqual([log.heard, log.opened, log.live, lang], [["two idli"], 1, 0, "en-IN"]);
  restore();
});
