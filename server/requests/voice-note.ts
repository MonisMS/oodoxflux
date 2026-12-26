import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { del, get, put } from "@vercel/blob";
import { AppError } from "../errors";
import { MAX_VOICE_NOTE_BYTES } from "@/shared/schemas/requests";

// Uses Vercel Blob when BLOB_READ_WRITE_TOKEN or BLOB_STORE_ID is configured, and falls back to
// a private local directory only in non-Vercel development environments.
const LOCAL_DIR = path.join(process.cwd(), ".local-uploads", "voice-notes");
const LOCAL_FILE_NAME_RE = /^\d+-[0-9a-f-]+\.[a-z0-9]+$/;

const hasBlobStore = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);

function isTrustedBlobUrl(storedPath: string): boolean {
  let url: URL;
  try {
    url = new URL(storedPath);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  if (!url.hostname.endsWith(".blob.vercel-storage.com")) return false;
  if (url.username || url.password) return false;
  return true;
}

const EXT_BY_MIME: Record<string, string> = {
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/mp4": "m4a",
  "audio/m4a": "m4a",
  "audio/x-m4a": "m4a",
  "audio/ogg": "ogg",
  "audio/opus": "opus",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/webm": "webm",
  "audio/aac": "aac",
};

const MIME_BY_EXT: Record<string, string> = {
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  opus: "audio/opus",
  wav: "audio/wav",
  webm: "audio/webm",
  aac: "audio/aac",
};

export function detectAudioMime(bytes: Uint8Array, fileName: string, rawType: string): string | null {
  void fileName;
  void rawType;

  // Ogg / Opus: "OggS"
  if (bytes.length >= 4 && bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) {
    return "audio/ogg";
  }
  // MP3 with ID3v2 header: "ID3"
  if (bytes.length >= 3 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    return "audio/mpeg";
  }
  // MPEG audio frame sync (Layer I/II/III)
  if (bytes.length >= 3 && bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0) {
    const b1 = bytes[1]!;
    const b2 = bytes[2]!;
    const versionBits = b1 & 0x18;
    const layerBits = b1 & 0x06;
    const bitrateIndex = (b2 >> 4) & 0x0f;
    const sampleRateIndex = (b2 >> 2) & 0x03;
    if (
      layerBits !== 0 &&
      versionBits !== 0x08 &&
      bitrateIndex !== 0 &&
      bitrateIndex !== 0x0f &&
      sampleRateIndex !== 0x03
    ) {
      return "audio/mpeg";
    }
    // ADTS AAC (layer bits == 00)
    if ((b1 & 0xf6) === 0xf0 && ((b2 >> 2) & 0x0f) !== 0x0f) {
      return "audio/aac";
    }
  }
  // WAV: "RIFF"...."WAVE"
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x41 &&
    bytes[10] === 0x56 &&
    bytes[11] === 0x45
  ) {
    return "audio/wav";
  }
  // MP4 / M4A: "ftyp" at offset 4..7
  if (bytes.length >= 8 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    return "audio/mp4";
  }
  // WebM (EBML header)
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return "audio/webm";
  }
  return null;
}

export async function saveVoiceNote(requestId: number, file: File): Promise<string> {
  if (file.size <= 0) {
    throw new AppError(400, "EMPTY_AUDIO", "The audio file is empty.");
  }
  if (file.size > MAX_VOICE_NOTE_BYTES) {
    throw new AppError(400, "AUDIO_TOO_LARGE", "Voice note must be under 4.5 MB.");
  }
  const buffer = Buffer.from(await file.arrayBuffer());
  const rawType = file.type || "";
  const contentType = detectAudioMime(new Uint8Array(buffer), file.name, rawType);
  if (!contentType) {
    throw new AppError(400, "BAD_AUDIO_TYPE", "Upload an audio voice note (mp3, m4a, ogg, opus, wav or webm).");
  }
  const rawBase = rawType.split(";")[0]!.trim().toLowerCase();
  const ext =
    contentType === "audio/ogg" && (file.name.toLowerCase().endsWith(".opus") || rawBase === "audio/opus")
      ? "opus"
      : (EXT_BY_MIME[contentType] ?? "bin");
  const key = `voice-notes/${requestId}-${randomUUID()}.${ext}`;

  if (hasBlobStore()) {
    try {
      const result = await put(key, buffer, {
        access: "private",
        contentType,
        addRandomSuffix: false,
      });
      if (!result.url) {
        throw new AppError(502, "UPLOAD_FAILED", "Could not save the voice note right now. Try again.");
      }
      return result.url;
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(502, "UPLOAD_FAILED", "Could not save the voice note right now. Try again.");
    }
  }

  if (process.env.VERCEL) {
    throw new AppError(503, "STORAGE_NOT_READY", "Voice note storage is not configured on this server.");
  }

  const fileName = `${requestId}-${randomUUID()}.${ext}`;
  await mkdir(LOCAL_DIR, { recursive: true });
  await writeFile(path.join(LOCAL_DIR, fileName), buffer);
  return `local:${fileName}`;
}

export async function readVoiceNote(storedPath: string): Promise<{ bytes: Uint8Array; contentType: string }> {
  if (storedPath.startsWith("local:")) {
    if (process.env.VERCEL || hasBlobStore()) {
      throw new AppError(404, "NOT_FOUND", "Voice note not found.");
    }
    const fileName = storedPath.slice("local:".length);
    if (!LOCAL_FILE_NAME_RE.test(fileName)) {
      throw new AppError(404, "NOT_FOUND", "Voice note not found.");
    }
    const ext = path.extname(fileName).slice(1);
    try {
      const data = await readFile(path.join(LOCAL_DIR, fileName));
      return { bytes: new Uint8Array(data), contentType: MIME_BY_EXT[ext] ?? "application/octet-stream" };
    } catch {
      throw new AppError(404, "NOT_FOUND", "Voice note not found.");
    }
  }

  if (!isTrustedBlobUrl(storedPath)) {
    throw new AppError(404, "NOT_FOUND", "Voice note not found.");
  }
  if (!hasBlobStore()) {
    throw new AppError(503, "STORAGE_NOT_READY", "Voice note storage is not configured on this server.");
  }

  let result: Awaited<ReturnType<typeof get>>;
  try {
    result = await get(storedPath, { access: "private" });
  } catch {
    throw new AppError(404, "NOT_FOUND", "Voice note not found.");
  }
  if (!result || result.statusCode !== 200) {
    throw new AppError(404, "NOT_FOUND", "Voice note not found.");
  }
  const contentType = result.blob.contentType || "audio/mpeg";
  return { bytes: new Uint8Array(await new Response(result.stream).arrayBuffer()), contentType };
}

export async function deleteVoiceNote(storedPath: string): Promise<void> {
  if (storedPath.startsWith("local:")) {
    if (process.env.VERCEL || hasBlobStore()) return;
    const fileName = storedPath.slice("local:".length);
    if (!LOCAL_FILE_NAME_RE.test(fileName)) return;
    await unlink(path.join(LOCAL_DIR, fileName)).catch(() => undefined);
    return;
  }

  if (!hasBlobStore() || !isTrustedBlobUrl(storedPath)) return;

  await del(storedPath).catch(() => undefined);
}
