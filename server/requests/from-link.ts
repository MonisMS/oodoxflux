import { splitWork } from "@/shared/split-work";
import { fleetSize, toolCounts } from "../scheduling/fleet";
import "server-only";
import { rows, sql, type Db, type Tx } from "../db";
import { AppError } from "../errors";
import { updateFarmer } from "../farmers";
import { audit } from "../scheduling/bookings";
import { indiaDay } from "@/shared/dates";
import { MOST_MACHINES, type LinkAsk, type LinkRequest } from "@/shared/schemas/requests";
import type { AskOptions } from "@/shared/schemas/portal";

// A farmer asks for a machine on their own private link. It joins the staff's Requests list like a phone call does.
// ASSUMPTION: 8 open requests are enough for one farmer, and nobody asks more than 180 days ahead.

const MOST_OPEN = 8;
const MOST_DAYS = 180;
/** How many of one kind a farmer can ask for: never more than Dharti owns. Two harvesters means 2, not 3. */
const most = sql`least(${MOST_MACHINES}::int, ${fleetSize})::int`;
const fromLink = sql`booking_request br JOIN audit_log a ON a.entity = 'booking_request' AND a.entity_id = br.id AND a.action = 'request.from_link'`;

/** What the farmer can choose from. */
export async function askOptions(db: Db, farmerId: number): Promise<AskOptions> {
  const [services, fields] = await Promise.all([
    rows<AskOptions["services"][number]>(db, sql`SELECT id, name, name_hi AS "nameHi", code, billing_unit AS "billingUnit", is_take_home AS "isTakeHome", ${most} AS most, ${toolCounts} AS tools FROM rental_service ORDER BY is_take_home, id`),
    rows<AskOptions["fields"][number]>(db, sql`SELECT f.id, f.label, f.area_acres::text AS acres, d.acres_per_bigha::text AS "acresPerBigha"
          FROM field f JOIN village v ON v.id = f.village_id JOIN district d ON d.id = v.district_id WHERE f.farmer_id = ${farmerId} ORDER BY f.label, f.id`),
  ]);
  const today = indiaDay(new Date());
  return { services, fields, today, last: indiaDay(Date.now() + MOST_DAYS * 86_400_000) };
}

/** Saves one request for each machine, all of them or none, so staff can give each its own time. */
export async function askFromLink(tx: Tx, farmerId: number, input: LinkAsk): Promise<{ id: number; ids: number[]; again: boolean }> {
  const today = indiaDay(new Date());
  if (input.preferredDate < today || input.preferredDate > indiaDay(Date.now() + MOST_DAYS * 86_400_000))
    throw new AppError(400, "PAST_DATE", "Choose today or a later day.", { preferredDate: "fieldErrors.today" });
  // Two taps wait for each other, and so does a call being logged for the same phone.
  const [farmer] = await rows<{ phone: string; name: string }>(tx, sql`SELECT phone, full_name AS name FROM farmer WHERE id = ${farmerId}`);
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`booking_request:${farmer!.phone}`}))`);
  const saved: { id: number; again: boolean }[] = [];
  for (const work of input.works) saved.push(...(await askForWork(tx, farmerId, farmer!.phone, input, work)));
  if (input.fullName && input.fullName !== farmer!.name) await updateFarmer(tx, farmerId, { fullName: input.fullName }, { id: null });
  if (saved.length === 0) throw new AppError(409, "ALREADY_BOOKED", "You already have this booking.");
  return { id: saved[0]!.id, ids: saved.map(({ id }) => id), again: saved.every(({ again }) => again) };
}

async function askForWork(tx: Tx, farmerId: number, phone: string, input: LinkAsk, work: LinkAsk["works"][number]) {
  const [service] = await rows<{ home: boolean; unit: string; most: number; tools: Record<string, number> }>(tx, sql`SELECT is_take_home AS home, billing_unit AS unit, ${most} AS most, ${toolCounts} AS tools FROM rental_service WHERE id = ${work.serviceId}`);
  if (!service) throw new AppError(400, "BAD_SERVICE", "Choose a service from the list.", { serviceId: "fieldErrors.choose" });
  const { machines } = work;
  if (machines > service.most) throw new AppError(400, "CHECK_FORM", "Check the form and try again.", { works: "fieldErrors.machines" });
  if (service.home && work.toolKind && machines > (service.tools[work.toolKind] ?? 0))
    throw new AppError(400, "CHECK_FORM", "Check tool availability.", { works: "fieldErrors.machines" });
  let quantity = work.estimatedQuantity;
  if (service.home && !work.toolKind) throw new AppError(400, "CHECK_FORM", "Check the form and try again.", { toolKind: "fieldErrors.tool" });
  if (!service.home) {
    if (!input.crop) throw new AppError(400, "CHECK_FORM", "Check the form and try again.", { crop: "fieldErrors.crop" });
    if (input.fieldId) {
      const [field] = await rows<{ acres: number }>(tx, sql`SELECT area_acres::float8 AS acres FROM field WHERE id = ${input.fieldId} AND farmer_id = ${farmerId}`);
      if (!field) throw new AppError(400, "WRONG_FIELD", "That field does not belong to this farmer.", { fieldId: "fieldErrors.field" });
      if (machines > 1 && service.unit === "acre") quantity ??= field.acres;
    }
  }
  const portions = service.home || quantity === undefined ? null : splitWork(quantity, machines);
  if (portions?.length === 0) throw new AppError(400, "CHECK_FORM", "Check the work quantity.", { works: "fieldErrors.splitWork" });
  // Only what fits the chosen work is kept.
  const asked: LinkRequest = service.home
    ? { serviceId: work.serviceId, toolKind: work.toolKind, preferredDate: input.preferredDate, estimatedQuantity: quantity }
    : { serviceId: work.serviceId, fieldId: input.fieldId, crop: input.crop, preferredDate: input.preferredDate, estimatedQuantity: quantity };
  const [booked] = await rows<{ count: number }>(
    tx,
    sql`SELECT count(*)::int AS count FROM booking WHERE farmer_id = ${farmerId} AND rental_service_id = ${asked.serviceId} AND status IN ('queued', 'scheduled')
          AND preferred_date = ${asked.preferredDate}::date AND field_id IS NOT DISTINCT FROM ${asked.fieldId ?? null}::bigint
          AND tool_kind IS NOT DISTINCT FROM ${asked.toolKind ?? null}::tool_kind`,
  );
  const note = input.note || null;
  const saved: { id: number; again: boolean }[] = [];
  // Those already booked are not asked for a second time.
  for (let machine = booked!.count + 1; machine <= machines; machine++) {
    const details: LinkRequest = machines > 1 ? { ...asked, estimatedQuantity: portions?.[machine - 1] ?? quantity, machine, machines } : asked;
    const open = await rows<{ id: number; same: boolean }>(
      tx,
      sql`SELECT br.id, a.details = ${JSON.stringify(details)}::jsonb AS same FROM ${fromLink}
          WHERE br.farmer_id = ${farmerId} AND br.status IN ('new', 'called_back') ORDER BY br.id`,
    );
    const same = open.find((request) => request.same);
    if (same) {
      if (note) await tx.execute(sql`UPDATE booking_request SET note = ${note} WHERE id = ${same.id}`);
      saved.push({ id: same.id, again: true });
      continue;
    }
    if (open.length >= MOST_OPEN) throw new AppError(409, "TOO_MANY_REQUESTS", "You have several open requests. The office will call you about them first.");
    const [created] = await rows<{ id: number }>(
      tx,
      sql`INSERT INTO booking_request (channel, caller_phone, farmer_id, rental_service_id, note)
          VALUES ('call', ${phone}, ${farmerId}, ${asked.serviceId}, ${note}) RETURNING id`,
    );
    // The channels in the database have none for the link, so the log says where it came from and what was chosen.
    await audit(tx, { id: null }, "request.from_link", "booking_request", created!.id, details);
    saved.push({ id: created!.id, again: false });
  }
  return saved;
}
