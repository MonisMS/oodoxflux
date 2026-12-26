import "server-only";
import { rows, sql, type Tx } from "../db";
import { queueMessage } from "../messages";
import { audit, type Actor } from "../scheduling/bookings";

/** Note appended when reopening a harvest auto-declines its unhandled follow-up request. */
export const REOPENED_FOLLOWUP_NOTE = "Reopened before billing";

/**
 * Every harvest is followed by a straw reaper, so the stubble is not burnt. Call it when a job is agreed: it adds one
 * request for staff to call about, and the farmer's message. Other work is ignored, a harvest split by a breakdown
 * waits for its last part, and calling again adds nothing. Returns the new request's id.
 */
export async function createStrawReaperRequest(tx: Tx, bookingId: number, actor: Actor): Promise<number | null> {
  const [first] = await rows<{ id: number }>(
    tx,
    sql`WITH RECURSIVE up AS (
          SELECT id, continues_booking_id, rental_service_id FROM booking WHERE id = ${bookingId}
          UNION ALL SELECT b.id, b.continues_booking_id, b.rental_service_id FROM booking b JOIN up ON b.id = up.continues_booking_id
        )
        SELECT up.id FROM up JOIN rental_service rs ON rs.id = up.rental_service_id
        JOIN booking root ON root.id = up.id
        WHERE up.continues_booking_id IS NULL AND rs.code = 'combine_harvester' AND root.crop = 'wheat'`,
  );
  if (!first) return null;
  // Two parts agreed at the same moment wait for each other here, so the last one sees both.
  await tx.execute(sql`SELECT 1 FROM booking WHERE id = ${first.id} FOR UPDATE`);
  const [request] = await rows<{ id: number; farmerId: number }>(
    tx,
    sql`WITH RECURSIVE part AS (
          SELECT id, status FROM booking WHERE id = ${first.id}
          UNION ALL SELECT b.id, b.status FROM booking b JOIN part ON b.continues_booking_id = part.id
        ), work AS (
          SELECT bool_and(jc.farmer_confirmed_at IS NOT NULL) AS agreed, trim_scale(sum(jc.area_covered_acres)) AS acres
          FROM part LEFT JOIN job_card jc ON jc.booking_id = part.id WHERE part.status <> 'cancelled'
        )
        INSERT INTO booking_request (channel, caller_phone, farmer_id, rental_service_id, parent_booking_id, note)
        SELECT 'system_followup', f.phone, f.id, reaper.id, b.id, concat_ws(', ', fi.label, work.acres || ' ' || CASE f.preferred_language WHEN 'hi' THEN 'एकड़' ELSE 'acres' END)
        FROM booking b JOIN farmer f ON f.id = b.farmer_id JOIN rental_service reaper ON reaper.code = 'straw_reaper'
        LEFT JOIN field fi ON fi.id = b.field_id CROSS JOIN work
        WHERE b.id = ${first.id} AND work.agreed
          -- Ignore follow-ups auto-declined by reopenJob(), while still respecting manual declines or active requests.
          AND NOT EXISTS (
            SELECT 1 FROM booking_request r JOIN part ON part.id = r.parent_booking_id
            WHERE NOT (
              r.channel = 'system_followup'
              AND r.status = 'declined'
              AND (r.note = ${REOPENED_FOLLOWUP_NOTE} OR r.note LIKE ${"%\n" + REOPENED_FOLLOWUP_NOTE})
            )
          )
          -- The farmer may have booked one for this field already.
          AND NOT EXISTS (SELECT 1 FROM booking own WHERE own.field_id = b.field_id AND own.rental_service_id = reaper.id
                          AND own.status <> 'cancelled' AND own.created_at >= b.created_at)
        RETURNING id, farmer_id AS "farmerId"`,
  );
  if (!request) return null;
  await queueMessage(tx, { farmerId: request.farmerId, template: "straw_reaper_offer", key: `straw_reaper_offer:${first.id}`, values: () => ({}) });
  await audit(tx, actor, "request.created", "booking_request", request.id, { channel: "system_followup", harvest: first.id });
  return request.id;
}
