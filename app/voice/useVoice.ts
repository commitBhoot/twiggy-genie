"use client";
import { useEffect, useRef, useState } from "react";

type State = "idle" | "listening" | "processing" | "speaking";
type Ui = {
  setState(state: State): void; setLevel(level: number): void; setError(message: string | null): void;
  setCanListen(can: boolean): void; onTranscript(text: string): void;
};

const MAX_RECORDING_MS = 60_000;
const STORAGE_KEY = "twiggy_voice_replies";
const NOTHING_HEARD = "I did not hear anything. Tap the mic and try again.";
const NO_CONNECTION = "Could not reach the server. Check your connection and try again.";
const MIC_FAILED = "Could not start the microphone. Try again or type your message.";
const MIC_ERRORS: Record<string, string> = {
  NotAllowedError: "Microphone access is blocked. Allow it in your browser settings, then try again.",
  NotFoundError: "No microphone found. Connect one or type your message.",
  NotReadableError: "Another app is using the microphone. Close it and try again.",
};
const RECOGNITION_ERRORS: Record<string, string> = {
  "not-allowed": MIC_ERRORS.NotAllowedError,
  "service-not-allowed": "This browser does not allow speech recognition. Please type your message.",
  "audio-capture": MIC_ERRORS.NotFoundError,
  "no-speech": NOTHING_HEARD,
  network: "Your browser's speech service could not be reached. Try again or type your message.",
};

// Set once the server says it has no speech key; shared so a remount does not waste another recording.
let useBrowserRecognition = false;
const browserRecognition = (): any => (globalThis as any).SpeechRecognition ?? (globalThis as any).webkitSpeechRecognition;

/** Splits a reply into short plain sentences: Chrome cuts off long speech, and each one gets its own language. */
export function speechParts(markdown: string): string[] {
  return markdown
    .replace(/!?\[([^[\]]*)\]\([^()]*\)/g, "$1")
    .replace(/^[-:| \t]{3,}$/gm, "")
    .replace(/^[ \t]*(#{1,6}|[-*+>])[ \t]+/gm, "")
    .replace(/^[ \t]*\||\|[ \t]*$/gm, "")
    .replace(/(?<![ \t])[ \t]*\|[ \t]*/g, ", ")
    .replace(/[*`#]+|~~/g, "")
    .replace(/_/g, " ")
    .replace(/([.!?।])\s+/g, "$1\n") // needs the space, so a price like 249.50 stays whole
    .split("\n").map((part) => part.trim()).filter(Boolean);
}

function meter(stream: MediaStream, setLevel: (level: number) => void): () => void {
  try {
    const context = new AudioContext();
    context.resume().catch(() => {});
    const analyser = context.createAnalyser();
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      const loudness = Math.sqrt(samples.reduce((sum, s) => sum + s * s, 0) / samples.length);
      setLevel(Math.min(1, loudness * 5)); // normal speech is about 0.05 to 0.2
    }, 80);
    return () => { clearInterval(timer); context.close().catch(() => {}); };
  } catch {
    return () => {}; // no level display, but recording still works
  }
}

/** All the voice logic, outside React so its functions stay the same between renders and it can be tested. */
export function createVoice(ui: Ui) {
  let phase: State | "opening" = "idle";
  let run = 0; // callbacks from an older attempt see a different number and do nothing
  let release = () => {}; // frees the microphone and timers
  let finish = () => {}; // ends the capture and keeps what was said
  let speech: SpeechSynthesisUtterance[] = []; // held here because Chrome drops events of collected utterances
  let lastSpoken = "";

  function go(next: typeof phase) {
    phase = next;
    ui.setState(next === "opening" ? "idle" : next); // "listening" only shows once words are really captured
  }
  function free() {
    const current = release;
    release = () => {};
    current();
    ui.setLevel(0);
  }
  function reset() { run++; free(); go("idle"); }
  function fail(message: string) { reset(); ui.setError(message); }
  function deliver(text: string) {
    if (!text.trim()) return fail(NOTHING_HEARD);
    reset();
    ui.onTranscript(text.trim());
  }

  async function record() {
    const id = run;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const stopTracks = () => stream.getTracks().forEach((track) => track.stop());
      if (id !== run) return stopTracks();
      release = stopTracks;
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (event) => { chunks.push(event.data); };
      recorder.onerror = () => { if (id === run) fail("The recording stopped. Try again or type your message."); };
      recorder.onstop = () => {
        if (id !== run) return;
        free();
        void upload(new Blob(chunks, { type: recorder.mimeType || chunks[0]?.type }));
      };
      recorder.start();
      const stopMeter = meter(stream, ui.setLevel);
      const timer = setTimeout(stop, MAX_RECORDING_MS);
      release = () => { clearTimeout(timer); stopMeter(); stopTracks(); };
      finish = () => { if (recorder.state !== "inactive") recorder.stop(); };
      go("listening");
    } catch (error) {
      if (id === run) fail(MIC_ERRORS[(error as Error).name] ?? MIC_FAILED);
    }
  }

  async function upload(audio: Blob) {
    const id = run;
    if (!audio.size) return fail(NOTHING_HEARD);
    go("processing");
    const form = new FormData();
    form.append("audio", audio, "recording");
    let response: Response, body: { text?: string; error?: string; code?: string };
    try {
      response = await fetch("/api/voice", { method: "POST", body: form, signal: AbortSignal.timeout(35_000) });
      body = await response.json().catch(() => ({}));
    } catch {
      if (id === run) fail(NO_CONNECTION);
      return;
    }
    if (id !== run) return;
    if (response.ok) return deliver(body.text ?? "");
    if (body.code === "VOICE_NOT_CONFIGURED") {
      useBrowserRecognition = true;
      if (browserRecognition()) return fail("Tap the mic again and repeat that. Your browser's own speech recognition will be used.");
      ui.setCanListen(false);
      return fail("Voice is not available in this browser. Please type your message.");
    }
    fail(response.status === 401 ? "Please sign in again to use voice." : body.error ?? "Voice is not working right now. Please type your message.");
  }

  // Privacy: browser recognition may send the audio to the browser vendor (Google for Chrome, Apple for Safari).
  function recognise() {
    const id = run;
    try {
      const recognition = new (browserRecognition())();
      let text = "", problem = "";
      recognition.lang = "en-IN";
      // not continuous: Android Chrome repeats words in that mode, which could double a quantity
      recognition.continuous = false;
      recognition.interimResults = false;
      const done = () => { if (id === run) problem ? fail(problem) : deliver(text); };
      recognition.onstart = () => { if (id === run) go("listening"); };
      // it gives no loudness, only whether it hears something
      recognition.onsoundstart = () => { if (id === run) ui.setLevel(0.6); };
      recognition.onsoundend = () => { if (id === run) ui.setLevel(0); };
      recognition.onresult = (event: any) => { text = Array.from(event.results, (r: any) => r[0].transcript).join(" "); };
      recognition.onerror = (event: any) => { problem = RECOGNITION_ERRORS[event.error] ?? MIC_FAILED; };
      recognition.onend = done;
      let timer = setTimeout(stop, MAX_RECORDING_MS);
      release = () => { clearTimeout(timer); recognition.abort(); };
      finish = () => {
        clearTimeout(timer);
        timer = setTimeout(done, 5000); // some browsers never send "end"
        recognition.stop();
      };
      recognition.start();
    } catch {
      if (id === run) fail(MIC_FAILED);
    }
  }

  function start() {
    if (phase !== "idle" && phase !== "speaking") return; // a double tap
    stopSpeaking();
    ui.setError(null);
    go("opening");
    if (useBrowserRecognition) recognise();
    else void record();
  }

  function stop() {
    if (phase === "opening") return reset();
    if (phase !== "listening") return;
    go("processing");
    finish();
  }

  function speak(text: string) {
    lastSpoken = text;
    // never talk into an open microphone
    if (!globalThis.speechSynthesis || (phase !== "idle" && phase !== "speaking")) return;
    stopSpeaking();
    const parts = speechParts(text).map((part) => {
      const utterance = new SpeechSynthesisUtterance(part);
      utterance.lang = /[\u0900-\u097F]/.test(part) ? "hi-IN" : "en-IN";
      return utterance;
    });
    if (!parts.length) return;
    speech = parts;
    parts[parts.length - 1].onend = () => { if (speech === parts) stopSpeaking(); };
    for (const utterance of parts) {
      utterance.onerror = () => {
        if (speech !== parts) return; // we cancelled it ourselves
        stopSpeaking();
        ui.setError("Could not read that aloud on this device.");
      };
      speechSynthesis.speak(utterance);
    }
    go("speaking");
  }

  function stopSpeaking() {
    if (!speech.length) return;
    speech = [];
    speechSynthesis.cancel();
    if (phase === "speaking") go("idle");
  }

  return {
    start, stop, speak, stopSpeaking,
    replay: () => { if (lastSpoken) speak(lastSpoken); },
    dispose: () => { stopSpeaking(); reset(); },
  };
}

export function useVoice(onTranscript: (text: string) => void) {
  const [state, setState] = useState<State>("idle");
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // browser features and saved settings are read after mounting, so the first render matches the server's
  const [canListen, setCanListen] = useState(false);
  const [canSpeak, setCanSpeak] = useState(false);
  const [voiceReplies, setReplies] = useState(false);
  const latest = useRef(onTranscript);
  const [voice] = useState(() => createVoice({
    setState, setLevel, setError, setCanListen, onTranscript: (text) => latest.current(text),
  }));

  useEffect(() => { latest.current = onTranscript; });
  useEffect(() => {
    setCanListen(useBrowserRecognition ? !!browserRecognition() : !!navigator.mediaDevices && "MediaRecorder" in window);
    setCanSpeak("speechSynthesis" in window);
    try { setReplies(localStorage.getItem(STORAGE_KEY) === "on"); } catch { /* storage blocked: stays off */ }
    return voice.dispose;
  }, [voice]);

  const [setVoiceReplies] = useState(() => (on: boolean) => {
    setReplies(on);
    if (!on) voice.stopSpeaking();
    try { localStorage.setItem(STORAGE_KEY, on ? "on" : "off"); } catch { /* storage blocked: lasts until reload */ }
  });

  const { start, stop, speak, stopSpeaking, replay } = voice;
  return { state, level, error, canListen, canSpeak, start, stop, speak, stopSpeaking, replay, voiceReplies, setVoiceReplies };
}
