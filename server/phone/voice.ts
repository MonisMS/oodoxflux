import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { CLIPS, type Clip } from "@/shared/phone-talk";

// The voice of the phone line. Sentences that are always the same are recorded once (npm run phone:voice), so they start
// at once, cost nothing, and still work when Sarvam is down or out of credit.

const FOLDER = path.join(process.cwd(), "server", "phone", "voice");
/** The raw sound in a WAV file of 8 kHz, 16-bit, one channel. */
export function soundIn(wav: Buffer): Buffer {
  for (let at = 12; at + 8 <= wav.length; at += 8 + wav.readUInt32LE(at + 4) + (wav.readUInt32LE(at + 4) % 2))
    if (wav.toString("latin1", at, at + 4) === "data") return wav.subarray(at + 8, Math.min(wav.length, at + 8 + wav.readUInt32LE(at + 4)));
  throw new Error("No sound in the WAV file");
}
/** Raw sound as a WAV file. */
export function toWav(sound: Uint8Array): Buffer<ArrayBuffer> {
  const head = Buffer.alloc(44);
  head.write("RIFF", 0, "latin1");
  head.writeUInt32LE(36 + sound.length, 4);
  head.write("WAVEfmt ", 8, "latin1");
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(8000, 24);
  head.writeUInt32LE(16000, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36, "latin1");
  head.writeUInt32LE(sound.length, 40);
  return Buffer.concat([head, sound]);
}

/** Speaks a sentence that was made for this call. */
export async function speak(text: string): Promise<Buffer> {
  if (!process.env.SARVAM_API_KEY) throw new Error("SARVAM_API_KEY is not set");
  const response = await fetch(process.env.SARVAM_SPEAK_URL || "https://api.sarvam.ai/text-to-speech", {
    method: "POST",
    signal: AbortSignal.timeout(8_000),
    headers: { "Content-Type": "application/json", "api-subscription-key": process.env.SARVAM_API_KEY },
    body: JSON.stringify({ text, language_code: "hi-IN", model: "bulbul:v3", speaker: "priya", speech_sample_rate: 8000, enable_preprocessing: true }),
  });
  if (!response.ok) throw new Error(`Sarvam could not speak: ${response.status} ${(await response.text()).slice(0, 200)}`);
  const { audios } = (await response.json()) as { audios: string[] };
  return soundIn(Buffer.from(audios[0]!, "base64"));
}

const known = new Map<Clip, Promise<Buffer>>();
export function clip(name: Clip): Promise<Buffer> {
  const sound = known.get(name) ?? readFile(path.join(FOLDER, `${name}.wav`)).then(soundIn).catch(() => speak(CLIPS[name]));
  known.set(name, sound);
  sound.catch(() => known.delete(name));
  return sound;
}
