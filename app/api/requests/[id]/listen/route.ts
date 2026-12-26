import { api, readId } from "@/server/api";
import { getDb, rows, sql } from "@/server/db";
import { AppError } from "@/server/errors";
import { listen } from "@/server/requests/listen";
import { readVoiceNote } from "@/server/requests/voice-note";
import { OFFICE } from "@/shared/roles";

export const maxDuration = 60;

/** Fills in the form from the voice note saved with a request. */
export const POST = api(OFFICE, async ({ context }) => {
  const id = await readId((context as { params: Promise<{ id: string }> }).params);
  const [request] = await rows<{ path: string | null; farmerId: number | null }>(
    getDb(),
    sql`SELECT voice_note_path AS path, farmer_id AS "farmerId" FROM booking_request WHERE id = ${id}`,
  );
  if (!request?.path) throw new AppError(404, "NOT_FOUND", "No voice note for this request.");
  return listen(getDb(), (await readVoiceNote(request.path)).bytes, request.farmerId);
});
