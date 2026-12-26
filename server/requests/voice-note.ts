import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { AppError } from "../errors";
import { ALLOWED_AUDIO_TYPES, MAX_VOICE_NOTE_BYTES } from "@/shared/schemas/requests";

// Uses Vercel Blob REST API when BLOB_READ_WRITE_TOKEN is configured, and falls back to
// a private local directory only in non-Vercel development environments.
const LOCAL_DIR = path.join(process.cwd(), ".local-uploads", "voice-notes");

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

function normaliseAudioType(rawType: string): string {
  const base = rawType.split(";")[0]!.trim().toLowerCase();
  if (!(ALLOWED_AUDIO_TYPES as readonly string[]).includes(base)) {
    throw new AppError(400, "BAD_AUDIO_TYPE", "Upload an audio voice note (mp3, m4a, ogg, opus, wav or webm).");
  }
  return base;
}

export async function saveVoiceNote(requestId: number, file: File): Promise<string> {
  if (file.size <= 0) {
    throw new AppError(400, "EMPTY_AUDIO", "The audio file is empty.");
  }
  if (file.size > MAX_VOICE_NOTE_BYTES) {
    throw new AppError(400, "AUDIO_TOO_LARGE", "Voice note must be under 4.5 MB.");
  }
  const contentType = normaliseAudioType(file.type || "");
  const ext = EXT_BY_MIME[contentType] ?? "bin";
  const key = `voice-notes/${requestId}-${randomUUID()}.${ext}`;
  const buffer = Buffer.from(await file.arrayBuffer());

  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (token) {
    const response = await fetch(`https://blob.vercel-storage.com/${key}`, {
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
      throw new AppError(400, "UPLOAD_FAILED", "Could not save the voice note right now. Try again.");
    }
    const data = (await response.json()) as { url?: string };
    if (!data.url) {
      throw new AppError(400, "UPLOAD_FAILED", "Could not save the voice note right now. Try again.");
    }
    return data.url;
  }

  if (process.env.VERCEL) {
    throw new AppError(400, "STORAGE_NOT_READY", "Voice note storage is not configured on this server.");
  }

  const fileName = `${requestId}-${randomUUID()}.${ext}`;
  await mkdir(LOCAL_DIR, { recursive: true });
  await writeFile(path.join(LOCAL_DIR, fileName), buffer);
  return `local:${fileName}`;
}

export async function readVoiceNote(storedPath: string): Promise<{ bytes: Uint8Array; contentType: string }> {
  if (storedPath.startsWith("local:")) {
    const fileName = path.basename(storedPath.slice("local:".length));
    if (!/^\d+-[0-9a-f-]+\.[a-z0-9]+$/.test(fileName)) {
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

  const url = new URL(storedPath);
  if (url.protocol !== "https:" || !url.hostname.endsWith(".vercel-storage.com")) {
    throw new AppError(404, "NOT_FOUND", "Voice note not found.");
  }
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  const response = await fetch(url.toString(), {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  if (!response.ok) {
    throw new AppError(404, "NOT_FOUND", "Voice note not found.");
  }
  const contentType = response.headers.get("content-type") ?? "audio/mpeg";
  return { bytes: new Uint8Array(await response.arrayBuffer()), contentType };
}
