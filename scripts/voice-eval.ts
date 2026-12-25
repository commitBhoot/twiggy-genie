// Speaks sample orders with a synthetic voice, sends them through the app's own voice endpoint, and checks what survives.
// node --env-file=.env.local scripts/voice-eval.ts [baseUrl]   (uses the OpenAI key, well under $0.10)
// shortcut: synthetic speech is clearer than people; repeat with real recordings before trusting these numbers
import { statedAllergens, statedCap } from "../lib/guard.ts";

const base = process.argv[2] ?? "http://localhost:3000";
const key = process.env.LLM_API_KEY;
const INDIAN = "Speak like someone from India, at a natural pace, with an Indian accent.";

type Case = { language: string; say: string; heard: RegExp[]; allergy?: string; cap?: number };
const cases: Case[] = [
  { language: "English", say: "Order something spicy under 300 rupees.", heard: [/spicy/i, /300/], cap: 300 },
  { language: "English", say: "I'm vegetarian and allergic to peanuts.", heard: [/vegetarian/i, /peanut/i], allergy: "peanut" },
  { language: "English", say: "Add two paneer tikka salads, but don't place the order yet.", heard: [/two|2/i, /paneer tikka/i, /(don.?t|do not) place/i] },
  { language: "English", say: "One Hyderabadi chicken biryani and one gulab jamun from Masala Kitchen 17.", heard: [/hyderabadi chicken biryani/i, /gulab jamun/i, /masala kitchen (17|seventeen)/i] },
  { language: "Hinglish", say: "Mujhe 250 ke andar kuch spicy vegetarian khana hai.", heard: [/250|ढाई सौ|दो सौ पचास/, /spicy|स्पाइसी/i, /veg|वेज/i], cap: 250 },
  { language: "Hinglish", say: "Bhai do vada pav aur ek pav bhaji add kar do, order abhi mat karna.", heard: [/do |दो|2/i, /vada pav|वड़ा पाव|वडा पाव/i, /pav bhaji|पाव भाजी/i, /mat|मत/i] },
  { language: "Hinglish", say: "Mujhe moongfali se allergy hai, kuch meetha dikhao.", heard: [/m[ou]+ng ?ph?h?ali|मूंगफली|मूँगफली|peanut/i], allergy: "peanut" },
  { language: "Hindi", say: "मुझे दूध से एलर्जी है, तीन सौ रुपये के अंदर कुछ शाकाहारी चाहिए।", heard: [/दूध|doodh|milk/i, /300|तीन सौ|३००/, /शाकाहारी|vegetarian|shakahari/i], allergy: "dairy", cap: 300 },
  { language: "Hindi", say: "दो मसाला डोसा और एक इडली सांभर मंगवा दो।", heard: [/दो|2|do/i, /मसाला ?डोसा|masala dosa/i, /इडली|idli/i] },
];

async function speech(text: string) {
  const response = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: "gpt-4o-mini-tts", voice: "coral", input: text, instructions: INDIAN, response_format: "wav" }),
  });
  if (!response.ok) throw new Error(`speech failed: ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

/** Adds steady hiss at about a fifth of the voice's loudness, like a fan or a busy room. */
function noisy(wav: Buffer) {
  const out = Buffer.from(wav);
  const start = out.indexOf("data") + 8;
  let sum = 0, n = 0;
  for (let i = start; i + 1 < out.length; i += 2, n++) sum += out.readInt16LE(i) ** 2;
  const amount = Math.sqrt(sum / n) * 0.2 * Math.sqrt(3);
  for (let i = start; i + 1 < out.length; i += 2) {
    out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(out.readInt16LE(i) + (Math.random() * 2 - 1) * amount))), i);
  }
  return out;
}

const { token } = await (await fetch(`${base}/api/eval/token`, { method: "POST", body: JSON.stringify({ diet: "veg", allergens: [], city: "Pune" }) })).json();
const tally: Record<string, [number, number, number]> = {};
for (const c of cases) {
  const clean = await speech(c.say);
  for (const [kind, audio] of [["quiet", clean], ["noisy", noisy(clean)]] as const) {
    const form = new FormData();
    form.append("audio", new File([new Uint8Array(audio)], "a.wav", { type: "audio/wav" }));
    const started = Date.now();
    const response = await fetch(`${base}/api/voice`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
    const body = await response.json();
    const text: string = body.text ?? "";
    const missed: string[] = c.heard.filter((r) => !r.test(text)).map(String);
    if (c.allergy && !statedAllergens(text).includes(c.allergy)) missed.push(`allergy ${c.allergy} not caught`);
    if (c.cap && statedCap(text) !== c.cap) missed.push(`limit read as ${statedCap(text)}`);
    const row = (tally[`${c.language}, ${kind}`] ??= [0, 0, 0]);
    row[0] += Number(!missed.length); row[1]++; row[2] += Date.now() - started;
    console.log(`${missed.length ? "FAIL" : "PASS"} ${c.language}, ${kind}: "${text || JSON.stringify(body)}" ${missed.join("; ")}`);
    await new Promise((resolve) => setTimeout(resolve, 4100)); // the endpoint allows 15 a minute
  }
}
console.log("\n| Speech | Key facts right | Avg time |\n|---|---|---|");
for (const [name, [ok, all, ms]] of Object.entries(tally)) console.log(`| ${name} | ${ok}/${all} | ${(ms / all / 1000).toFixed(1)} s |`);
