import { AppError } from "./errors.ts";

export const MAX_AUDIO_BYTES = 10 * 1024 * 1024;

// what MediaRecorder produces, plus wav; the provider reads the format from the file extension
const EXTENSIONS: Record<string, string> = {
  "audio/webm": "webm", "audio/mp4": "mp4", "audio/ogg": "ogg",
  "audio/wav": "wav", "audio/x-wav": "wav", "audio/wave": "wav",
};

// Spelling hints only. No allergens, diets or numbers: a bias there could turn a mishearing into a dangerous order.
const KEYWORDS = [
  "biryani", "paneer", "masala dosa", "thali", "pav bhaji", "vada pav", "pani puri", "chaat", "bhel", "dabeli",
  "khichdi", "tikka", "Hyderabadi", "gulab jamun", "rasmalai", "upma", "Manchurian", "Hakka noodles", "Chettinad",
  "idli sambar", "medu vada", "Schezwan", "kathi roll", "chikki", "jeera rice", "dal makhani", "kadai", "chole bhature",
  "aloo paratha", "rogan josh",
];

export function checkAudio(audio: unknown): File {
  if (!(audio instanceof File)) throw new AppError("Send a recording in the audio field", 400, "NO_AUDIO");
  if (!audio.size) throw new AppError("The recording was empty. Try again", 400, "EMPTY_AUDIO");
  if (audio.size > MAX_AUDIO_BYTES) throw tooLarge();
  if (!extension(audio)) throw new AppError("That audio format is not supported", 415, "UNSUPPORTED_AUDIO");
  return audio;
}

export const tooLarge = () => new AppError("That recording is too long. Keep it under a minute", 413, "AUDIO_TOO_LARGE");

// "audio/webm;codecs=opus" -> "webm"
const extension = (audio: File) => EXTENSIONS[audio.type.split(";")[0].trim().toLowerCase()];

/** The only code that knows the speech provider. Swap the provider by rewriting this function. */
export async function transcribe(audio: File, timeoutMs = 25_000): Promise<string> {
  const key = process.env.STT_API_KEY;
  if (!key) throw new AppError("Voice is not set up on this server", 503, "VOICE_NOT_CONFIGURED");
  const base = (process.env.STT_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");

  const form = new FormData();
  form.append("file", audio, `audio.${extension(audio)}`);
  form.append("model", process.env.STT_MODEL || "gpt-transcribe");
  for (const language of ["en", "hi"]) form.append("languages[]", language);
  for (const keyword of KEYWORDS) form.append("keywords[]", keyword);

  try {
    const response = await fetch(`${base}/audio/transcriptions`, {
      method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(timeoutMs),
    });
    // the provider's error body can quote part of the key, so only the status is kept
    if (!response.ok) throw new Error(`status ${response.status}`);
    const { text } = await response.json() as { text?: unknown };
    if (typeof text !== "string") throw new Error("no text in the response");
    return text.trim();
  } catch (error) {
    const { name, message, cause } = error as Error & { cause?: { code?: string } };
    if (name === "TimeoutError") throw new AppError("That took too long. Try again or type your message", 504, "VOICE_TIMEOUT");
    // messages from fetch and JSON.parse can quote the key or the provider's body, so only our own are logged
    console.error("Speech provider failed:", name === "Error" ? message : cause?.code ?? name);
    throw new AppError("Could not turn that into text. Try again or type your message", 502, "VOICE_FAILED");
  }
}
