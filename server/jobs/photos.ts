import "server-only";
import { createHash } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { BlobNotFoundError, del, get, put } from "@vercel/blob";
import { AppError } from "../errors";

/** Vercel refuses request bodies over 4.5 MB. */
const MAX_BYTES = 4_500_000;
const TYPES: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };
const PHOTO_PATH = /^jobs\/\d+\/[a-f0-9]+\.(jpg|png|webp)$/;

function isTrustedBlobUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.endsWith(".blob.vercel-storage.com");
  } catch {
    return false;
  }
}

const hasBlobStore = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
/** On a laptop without Vercel Blob, photos go to the uploads folder. */
const localFile = (name: string) => {
  if (process.env.VERCEL) throw new Error("Vercel Blob is not set up: photos would be lost");
  return path.join(/* turbopackIgnore: true */ process.cwd(), "uploads", name);
};

/** What the file really is, from its first bytes. The name and type a phone sends prove nothing. */
function imageKind(bytes: Buffer): string | null {
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "jpg";
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WEBP") return "webp";
  return null;
}

/** Stores a photo and returns its path. The path comes from the content, so the same photo is stored once. */
export async function storePhoto(jobId: number, request: Request): Promise<string> {
  const tooLarge = () => new AppError(400, "PHOTO_TOO_LARGE", "This photo is too large. Take it again.");
  if (Number(request.headers.get("content-length")) > MAX_BYTES) throw tooLarge();
  const bytes = Buffer.from(await request.arrayBuffer());
  if (bytes.length > MAX_BYTES) throw tooLarge();
  const kind = imageKind(bytes);
  if (!kind) throw new AppError(400, "BAD_PHOTO", "Choose a JPEG, PNG or WebP photo.");
  const name = `jobs/${jobId}/${createHash("sha256").update(bytes).digest("hex")}.${kind}`;
  if (hasBlobStore()) {
    await put(name, bytes, { access: "private", contentType: TYPES[kind], addRandomSuffix: false, allowOverwrite: true });
  } else {
    const file = localFile(name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, bytes);
  }
  return name;
}

const MAX_SIGNATURE_BYTES = 500_000;
const SIGNATURE_PATH = /^signatures\/\d+\/[a-f0-9]+\.png$/;

/** D5: Store a farmer-drawn PNG signature from a data URL. */
export async function storeSignature(jobId: number, dataUrl: string): Promise<string> {
  const prefix = "data:image/png;base64,";
  if (!dataUrl.startsWith(prefix)) throw new AppError(400, "BAD_PHOTO", "Invalid signature image.");
  const bytes = Buffer.from(dataUrl.slice(prefix.length), "base64");
  if (bytes.length === 0 || bytes.length > MAX_SIGNATURE_BYTES) {
    throw new AppError(400, "PHOTO_TOO_LARGE", "Invalid signature size.");
  }
  if (imageKind(bytes) !== "png") throw new AppError(400, "BAD_PHOTO", "Signature must be a PNG image.");
  const name = `signatures/${jobId}/${createHash("sha256").update(bytes).digest("hex")}.png`;
  if (hasBlobStore()) {
    await put(name, bytes, { access: "private", contentType: "image/png", addRandomSuffix: false, allowOverwrite: true });
  } else {
    const file = localFile(name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, bytes);
  }
  return name;
}

/** Sends a stored photo. Check first that this login may see the job. */
export async function photoResponse(name: string): Promise<Response> {
  const body = hasBlobStore()
    ? ((await get(name, { access: "private" }))?.stream ?? null)
    : await readFile(localFile(name)).then((bytes) => new Uint8Array(bytes), () => null);
  if (!body) throw new AppError(404, "NOT_FOUND", "Not found.");
  return new Response(body, {
    headers: {
      "Content-Type": TYPES[name.split(".").pop()!] ?? "application/octet-stream",
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** Removes a stored photo on a best-effort basis, ignoring missing files and invalid paths. */
export async function deletePhoto(storedPath: string): Promise<void> {
  const isRelative = PHOTO_PATH.test(storedPath) || SIGNATURE_PATH.test(storedPath);
  if (!isRelative && !isTrustedBlobUrl(storedPath)) return;
  if (hasBlobStore()) {
    try {
      await del(storedPath);
    } catch (error) {
      if (error instanceof BlobNotFoundError) return;
      throw error;
    }
  } else if (isRelative) {
    const uploadsRoot = path.resolve(/* turbopackIgnore: true */ process.cwd(), "uploads") + path.sep;
    const file = localFile(storedPath);
    if (!path.resolve(file).startsWith(uploadsRoot)) return;
    try {
      await unlink(file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw error;
    }
  }
}
