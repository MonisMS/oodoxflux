import { api, readId } from "@/server/api";
import { getDb, rows, sql, withTransaction } from "@/server/db";
import { AppError } from "@/server/errors";
import { readVoiceNote, saveVoiceNote } from "@/server/requests/voice-note";
import { audit } from "@/server/scheduling/bookings";
import { OFFICE } from "@/shared/roles";

export const GET = api(OFFICE, async ({ context }) => {
  const id = await readId((context as { params: Promise<{ id: string }> }).params);
  const [req] = await rows<{ voiceNotePath: string | null }>(
    getDb(),
    sql`SELECT voice_note_path AS "voiceNotePath" FROM booking_request WHERE id = ${id}`,
  );
  if (!req?.voiceNotePath) throw new AppError(404, "NOT_FOUND", "No voice note for this request.");
  const { bytes, contentType } = await readVoiceNote(req.voiceNotePath);
  return new Response(Buffer.from(bytes), {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

export const POST = api(OFFICE, async ({ request, user, context }) => {
  const id = await readId((context as { params: Promise<{ id: string }> }).params);
  const [existing] = await rows<{ id: number }>(getDb(), sql`SELECT id FROM booking_request WHERE id = ${id}`);
  if (!existing) throw new AppError(404, "NOT_FOUND", "Request not found.");

  const form = await request.formData().catch(() => null);
  const file = form?.get("audio");
  if (!(file instanceof File)) {
    throw new AppError(400, "MISSING_AUDIO", "Choose an audio file to attach.");
  }

  const storedPath = await saveVoiceNote(id, file);
  await withTransaction(async (tx) => {
    await tx.execute(sql`UPDATE booking_request SET voice_note_path = ${storedPath} WHERE id = ${id}`);
    await audit(tx, user, "request.voice_note_attached", "booking_request", id, { size: file.size, type: file.type });
  });
  return { ok: true, hasVoiceNote: true };
});
