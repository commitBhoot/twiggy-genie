import { userFromRequest } from "../../../lib/auth.ts";
import { AppError } from "../../../lib/errors.ts";
import { rateLimit } from "../../../lib/limit.ts";
import { checkAudio, MAX_AUDIO_BYTES, tooLarge, transcribe } from "../../../lib/voice.ts";

export const maxDuration = 30;

/** Reads the upload but gives up as soon as it is too big, whatever Content-Length says. */
async function readForm(request: Request): Promise<FormData> {
  const limit = MAX_AUDIO_BYTES + 64 * 1024; // room for the multipart wrapping
  let size = 0;
  const capped = request.body?.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      size += chunk.byteLength;
      if (size > limit) controller.error(tooLarge());
      else controller.enqueue(chunk);
    },
  }));
  try {
    return await new Response(capped, { headers: { "Content-Type": request.headers.get("content-type") ?? "" } }).formData();
  } catch {
    throw size > limit ? tooLarge() : new AppError("Send a recording in the audio field", 400, "NO_AUDIO");
  }
}

export async function POST(request: Request) {
  try {
    const user = await userFromRequest(request);
    rateLimit(`voice:${user.id}`, 15);
    const audio = checkAudio((await readForm(request)).get("audio"));
    return Response.json({ text: await transcribe(audio) });
  } catch (error) {
    if (error instanceof AppError) return Response.json({ error: error.message, code: error.code }, { status: error.status });
    console.error(error);
    return Response.json({ error: "Internal error", code: "INTERNAL" }, { status: 500 });
  }
}
