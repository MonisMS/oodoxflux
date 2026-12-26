import { api, readId } from "@/server/api";
import { getDb, rows, sql } from "@/server/db";
import { AppError } from "@/server/errors";
import { countListening, listen } from "@/server/requests/listen";
import { readVoiceNote } from "@/server/requests/voice-note";
import { OFFICE } from "@/shared/roles";

export const maxDuration = 60;

/** Fills in the form from the voice note saved with a request. */
export const POST = api(OFFICE, async ({ context, user }) => {
  const id = await readId((context as { params: Promise<{ id: string }> }).params);
  const [request] = await rows<{ path: string | null; farmerId: number | null }>(
    getDb(),
    sql`SELECT voice_note_path AS path, farmer_id AS "farmerId" FROM booking_request WHERE id = ${id}`,
  );
  if (!request?.path) throw new AppError(404, "NOT_FOUND", "No voice note for this request.");
  const { bytes } = await readVoiceNote(request.path);
  await countListening("app_user", user.id, bytes.byteLength);
  const found = await listen(getDb(), new Uint8Array(bytes), request.farmerId);
  // The words are kept with the request, so the next person reads them and nobody pays for them again.
  await getDb().execute(sql`UPDATE booking_request SET note = ${found.heard} WHERE id = ${id} AND coalesce(trim(note), '') = ''`);
  return found;
});
