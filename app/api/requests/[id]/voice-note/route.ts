import { api, readId } from "@/server/api";
import { getDb, rows, sql, withTransaction } from "@/server/db";
import { AppError } from "@/server/errors";
import { deleteVoiceNote, readVoiceNote, saveVoiceNote } from "@/server/requests/voice-note";
import { audit } from "@/server/scheduling/bookings";
import { OFFICE } from "@/shared/roles";
import { MAX_VOICE_NOTE_BYTES } from "@/shared/schemas/requests";

const BASE_HEADERS = {
  "Accept-Ranges": "bytes",
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
} as const;

type ParsedRange = { kind: "ok"; start: number; end: number } | { kind: "unsatisfiable" };

function parseByteRange(rangeHeader: string, total: number): ParsedRange | null {
  if (!/^bytes=/i.test(rangeHeader)) return null;
  const spec = rangeHeader.slice(6).trim();
  const match = /^(\d*)-(\d*)$/.exec(spec);
  if (!match) return { kind: "unsatisfiable" };
  const [, startStr, endStr] = match;
  if (!startStr && !endStr) return { kind: "unsatisfiable" };
  if (total === 0) return { kind: "unsatisfiable" };

  if (!startStr) {
    const suffix = Number(endStr);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return { kind: "unsatisfiable" };
    return { kind: "ok", start: Math.max(0, total - suffix), end: total - 1 };
  }

  const start = Number(startStr);
  if (!Number.isSafeInteger(start) || start >= total) return { kind: "unsatisfiable" };

  if (!endStr) {
    return { kind: "ok", start, end: total - 1 };
  }

  const parsedEnd = Number(endStr);
  if (!Number.isSafeInteger(parsedEnd) || start > parsedEnd) return { kind: "unsatisfiable" };
  return { kind: "ok", start, end: Math.min(parsedEnd, total - 1) };
}

export const GET = api(OFFICE, async ({ request, context }) => {
  const id = await readId((context as { params: Promise<{ id: string }> }).params);
  const [req] = await rows<{ voiceNotePath: string | null }>(
    getDb(),
    sql`SELECT voice_note_path AS "voiceNotePath" FROM booking_request WHERE id = ${id}`,
  );
  if (!req?.voiceNotePath) throw new AppError(404, "NOT_FOUND", "No voice note for this request.");
  const { bytes, contentType } = await readVoiceNote(req.voiceNotePath);
  const total = bytes.byteLength;
  const rangeHeader = request.headers.get("range");
  if (rangeHeader) {
    const parsed = parseByteRange(rangeHeader, total);
    if (parsed?.kind === "unsatisfiable") {
      return new Response(null, {
        status: 416,
        headers: {
          ...BASE_HEADERS,
          "Content-Range": `bytes */${total}`,
        },
      });
    }
    if (parsed?.kind === "ok") {
      const slice = bytes.subarray(parsed.start, parsed.end + 1);
      return new Response(Buffer.from(slice), {
        status: 206,
        headers: {
          ...BASE_HEADERS,
          "Content-Type": contentType,
          "Content-Length": String(slice.byteLength),
          "Content-Range": `bytes ${parsed.start}-${parsed.end}/${total}`,
        },
      });
    }
  }
  return new Response(Buffer.from(bytes), {
    status: 200,
    headers: {
      ...BASE_HEADERS,
      "Content-Type": contentType,
      "Content-Length": String(total),
    },
  });
});

export const POST = api(OFFICE, async ({ request, user, context }) => {
  const id = await readId((context as { params: Promise<{ id: string }> }).params);
  const [existing] = await rows<{ status: string }>(
    getDb(),
    sql`SELECT status FROM booking_request WHERE id = ${id}`,
  );
  if (!existing) throw new AppError(404, "NOT_FOUND", "Request not found.");
  if (existing.status === "booked" || existing.status === "declined") {
    throw new AppError(409, "REQUEST_HANDLED", "This request has already been handled.");
  }

  const rawContentLength = request.headers.get("content-length");
  const contentLength = rawContentLength === null ? NaN : Number(rawContentLength);
  if (Number.isFinite(contentLength) && contentLength > MAX_VOICE_NOTE_BYTES + 65_536) {
    throw new AppError(400, "AUDIO_TOO_LARGE", "Voice note must be under 4.5 MB.");
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get("audio");
  if (!(file instanceof File)) {
    throw new AppError(400, "MISSING_AUDIO", "Choose an audio file to attach.");
  }

  const storedPath = await saveVoiceNote(id, file);
  let previousPath: string | null;
  try {
    previousPath = await withTransaction(async (tx) => {
      const [row] = await rows<{ status: string; voiceNotePath: string | null }>(
        tx,
        sql`SELECT status, voice_note_path AS "voiceNotePath" FROM booking_request WHERE id = ${id} FOR UPDATE`,
      );
      if (!row) throw new AppError(404, "NOT_FOUND", "Request not found.");
      if (row.status === "booked" || row.status === "declined") {
        throw new AppError(409, "REQUEST_HANDLED", "This request has already been handled.");
      }
      await tx.execute(sql`UPDATE booking_request SET voice_note_path = ${storedPath} WHERE id = ${id}`);
      await audit(tx, user, "request.voice_note_attached", "booking_request", id, { size: file.size, type: file.type });
      return row.voiceNotePath;
    });
  } catch (error) {
    await deleteVoiceNote(storedPath);
    throw error;
  }
  if (previousPath && previousPath !== storedPath) {
    await deleteVoiceNote(previousPath);
  }
  return { ok: true, hasVoiceNote: true };
});
