import "server-only";
import { rows, sql, type Db, type Tx } from "../db";
import { AppError } from "../errors";
import { audit } from "../scheduling/bookings";
import { indiaDay } from "@/shared/dates";
import type { LinkRequest } from "@/shared/schemas/requests";
import type { AskOptions } from "@/shared/schemas/portal";

// A farmer asks for a machine on their own private link. It joins the staff's Requests list like a phone call does.
// ASSUMPTION: 5 open requests are enough for one farmer, and nobody asks more than 180 days ahead.

const MOST_OPEN = 5;
const MOST_DAYS = 180;
const fromLink = sql`booking_request br JOIN audit_log a ON a.entity = 'booking_request' AND a.entity_id = br.id AND a.action = 'request.from_link'`;

/** What the farmer can choose from, and what they have asked for already. */
export async function askOptions(db: Db, farmerId: number): Promise<AskOptions> {
  const [services, fields, open] = await Promise.all([
    rows<AskOptions["services"][number]>(db, sql`SELECT id, name, name_hi AS "nameHi", is_take_home AS "isTakeHome" FROM rental_service ORDER BY is_take_home, id`),
    rows<AskOptions["fields"][number]>(db, sql`SELECT id, label, area_acres::text AS acres FROM field WHERE farmer_id = ${farmerId} ORDER BY label, id`),
    rows<AskOptions["open"][number]>(
      db,
      sql`SELECT br.id, rs.name, rs.name_hi AS "nameHi", a.details->>'preferredDate' AS day
          FROM ${fromLink} JOIN rental_service rs ON rs.id = br.rental_service_id
          WHERE br.farmer_id = ${farmerId} AND br.status IN ('new', 'called_back') ORDER BY br.id`,
    ),
  ]);
  const today = indiaDay(new Date());
  return { services, fields, open, today, last: indiaDay(Date.now() + MOST_DAYS * 86_400_000) };
}

export async function askFromLink(tx: Tx, farmerId: number, input: LinkRequest): Promise<{ id: number; again: boolean }> {
  const today = indiaDay(new Date());
  if (input.preferredDate < today || input.preferredDate > indiaDay(Date.now() + MOST_DAYS * 86_400_000))
    throw new AppError(400, "PAST_DATE", "Choose today or a later day.", { preferredDate: "Choose today or a later day" });
  // Two taps wait for each other, and so does a call being logged for the same phone.
  const [farmer] = await rows<{ phone: string }>(tx, sql`SELECT phone FROM farmer WHERE id = ${farmerId}`);
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`booking_request:${farmer!.phone}`}))`);
  const [service] = await rows<{ home: boolean }>(tx, sql`SELECT is_take_home AS home FROM rental_service WHERE id = ${input.serviceId}`);
  if (!service) throw new AppError(400, "BAD_SERVICE", "Choose a service from the list.", { serviceId: "Choose a service" });
  // Only what fits the chosen work is kept.
  const asked: LinkRequest = service.home
    ? { serviceId: input.serviceId, toolKind: input.toolKind, preferredDate: input.preferredDate }
    : { serviceId: input.serviceId, fieldId: input.fieldId, crop: input.crop, preferredDate: input.preferredDate };
  if (service.home && !asked.toolKind) throw new AppError(400, "CHECK_FORM", "Check the form and try again.", { toolKind: "Choose the tool" });
  if (!service.home && !asked.crop) throw new AppError(400, "CHECK_FORM", "Check the form and try again.", { crop: "Choose the crop" });
  if (asked.fieldId) {
    const [field] = await rows(tx, sql`SELECT 1 FROM field WHERE id = ${asked.fieldId} AND farmer_id = ${farmerId}`);
    if (!field) throw new AppError(400, "WRONG_FIELD", "That field does not belong to this farmer.", { fieldId: "Choose this farmer's field" });
  }
  const [booked] = await rows(
    tx,
    sql`SELECT 1 FROM booking WHERE farmer_id = ${farmerId} AND rental_service_id = ${asked.serviceId} AND status IN ('queued', 'scheduled')
          AND preferred_date = ${asked.preferredDate}::date AND field_id IS NOT DISTINCT FROM ${asked.fieldId ?? null}::bigint
          AND tool_kind IS NOT DISTINCT FROM ${asked.toolKind ?? null}::tool_kind`,
  );
  if (booked) throw new AppError(409, "ALREADY_BOOKED", "You already have this booking.");
  const open = await rows<{ id: number; same: boolean }>(
    tx,
    sql`SELECT br.id, a.details = ${JSON.stringify(asked)}::jsonb AS same FROM ${fromLink}
        WHERE br.farmer_id = ${farmerId} AND br.status IN ('new', 'called_back') ORDER BY br.id`,
  );
  const note = input.note || null;
  const same = open.find((request) => request.same);
  if (same) {
    if (note) await tx.execute(sql`UPDATE booking_request SET note = ${note} WHERE id = ${same.id}`);
    return { id: same.id, again: true };
  }
  if (open.length >= MOST_OPEN) throw new AppError(409, "TOO_MANY_REQUESTS", "You have several open requests. The office will call you about them first.");
  const [created] = await rows<{ id: number }>(
    tx,
    sql`INSERT INTO booking_request (channel, caller_phone, farmer_id, rental_service_id, note)
        VALUES ('call', ${farmer!.phone}, ${farmerId}, ${asked.serviceId}, ${note}) RETURNING id`,
  );
  // The channels in the database have none for the link, so the log says where it came from and what was chosen.
  await audit(tx, { id: null }, "request.from_link", "booking_request", created!.id, asked);
  return { id: created!.id, again: false };
}
