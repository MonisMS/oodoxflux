import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { AppError } from "../errors";
import { MAX_VOICE_NOTE_BYTES } from "@/shared/schemas/requests";

// Uses Vercel Blob REST API when BLOB_READ_WRITE_TOKEN is configured, and falls back to
// a private local directory only in non-Vercel development environments.
const LOCAL_DIR = path.join(process.cwd(), ".local-uploads", "voice-notes");
const LOCAL_FILE_NAME_RE = /^\d+-[0-9a-f-]+\.[a-z0-9]+$/;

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

  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (token) {
    let response: Response;
    let data: { url?: string };
    try {
      response = await fetch(`https://blob.vercel-storage.com/${key}`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          "x-api-version": "7",
          "x-content-type": contentType,
          "x-cache-control-max-age": "31536000",
        },
        body: buffer,
      });
      if (!response.ok) {
        throw new AppError(502, "UPLOAD_FAILED", "Could not save the voice note right now. Try again.");
      }
      data = (await response.json()) as { url?: string };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(502, "UPLOAD_FAILED", "Could not save the voice note right now. Try again.");
    }
    if (!data.url) {
      throw new AppError(502, "UPLOAD_FAILED", "Could not save the voice note right now. Try again.");
    }
    return data.url;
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

  let url: URL;
  try {
    url = new URL(storedPath);
  } catch {
    throw new AppError(404, "NOT_FOUND", "Voice note not found.");
  }
  if (url.protocol !== "https:" || !url.hostname.endsWith(".vercel-storage.com")) {
    throw new AppError(404, "NOT_FOUND", "Voice note not found.");
  }
  const isPublicBlob = url.hostname.endsWith(".public.blob.vercel-storage.com");
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  let response: Response;
  try {
    response = await fetch(url.toString(), {
      headers: !isPublicBlob && token ? { Authorization: `Bearer ${token}` } : undefined,
      redirect: "error",
    });
  } catch {
    throw new AppError(404, "NOT_FOUND", "Voice note not found.");
  }
  if (!response.ok) {
    throw new AppError(404, "NOT_FOUND", "Voice note not found.");
  }
  const contentType = response.headers.get("content-type") ?? "audio/mpeg";
  return { bytes: new Uint8Array(await response.arrayBuffer()), contentType };
}

export async function deleteVoiceNote(storedPath: string): Promise<void> {
  if (storedPath.startsWith("local:")) {
    const fileName = storedPath.slice("local:".length);
    if (!LOCAL_FILE_NAME_RE.test(fileName)) return;
    await unlink(path.join(LOCAL_DIR, fileName)).catch(() => undefined);
    return;
  }

  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) return;

  let url: URL;
  try {
    url = new URL(storedPath);
  } catch {
    return;
  }
  if (url.protocol !== "https:" || !url.hostname.endsWith(".vercel-storage.com")) return;

  await fetch("https://blob.vercel-storage.com/delete", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "x-api-version": "7",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ urls: [storedPath] }),
    redirect: "error",
  }).catch(() => undefined);
}
