import { publicApi } from "@/server/api";
import { getDb, rows, sql, withTransaction } from "@/server/db";
import { AppError } from "@/server/errors";
import { readFarmerLink } from "@/server/farmers/link";
import { canListen, listen, readAudio } from "@/server/requests/listen";
import { audit } from "@/server/scheduling/bookings";

export const maxDuration = 60;
/** ASSUMPTION: 20 recordings an hour are enough for one farmer. Each one costs money. */
const MOST = 20;

/** The farmer speaks on their own page and gets the form filled in. Nothing is sent to the office yet. */
export const POST = publicApi(async (request, context: RouteContext<"/api/f/[token]/listen">) => {
  const db = getDb();
  const farmer = await readFarmerLink(db, (await context.params).token);
  if (!farmer) throw new AppError(404, "NOT_FOUND", "Not found.");
  const audio = await readAudio(request);
  if (canListen())
    await withTransaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`listen:${farmer.id}`}))`);
      const [used] = await rows<{ count: number }>(
        tx,
        sql`SELECT count(*) AS count FROM audit_log WHERE entity = 'farmer' AND entity_id = ${farmer.id} AND action = 'farmer.spoke' AND at > now() - interval '1 hour'`,
      );
      if (used!.count >= MOST) throw new AppError(429, "SPOKE_TOO_OFTEN", "Please fill in the form, or try speaking again later.");
      await audit(tx, { id: null }, "farmer.spoke", "farmer", farmer.id, { bytes: audio.byteLength });
    });
  return listen(db, audio, farmer.id);
});
