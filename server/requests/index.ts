import "server-only";
import { fleetSize, toolCounts } from "../scheduling/fleet";
import { rows, sql, type Db, type Tx } from "../db";
import { AppError } from "../errors";
import { createFarmer, escapeLike } from "../farmers";
import { audit, type Actor } from "../scheduling/bookings";
import type {
  CallBackInput,
  CallOutcome,
  LinkRequest,
  DeclineRequestInput,
  RequestChannel,
  RequestCreateInput,
  RequestFieldSummary,
  RequestItem,
  RequestListQuery,
  RequestPage,
  RequestStatus,
  ServiceOption,
} from "@/shared/schemas/requests";

type RowOf<T> = T & Record<string, unknown>;
const typedRows = <T>(db: Db, query: ReturnType<typeof sql>) => rows<RowOf<T>>(db, query);

const MERGEABLE_CHANNELS: RequestChannel[] = ["call", "missed_call", "whatsapp_voice", "walk_in"];
const MAX_BACKDATE_MS = 7 * 24 * 3_600_000;

export async function listServiceOptions(db: Db): Promise<ServiceOption[]> {
  return typedRows<ServiceOption>(
    db,
    sql`SELECT id, code, name, name_hi AS "nameHi", billing_unit AS "billingUnit", is_take_home AS "isTakeHome",
               CASE WHEN billing_unit = 'hour' THEN (
                 SELECT CASE WHEN count(*) >= 10 THEN sum(jc.hour_meter_end - jc.hour_meter_start) / sum(jc.area_covered_acres) END
                 FROM job_card jc JOIN booking b ON b.id = jc.booking_id
                 WHERE b.rental_service_id = rental_service.id AND jc.area_covered_acres > 0 AND jc.hour_meter_end > jc.hour_meter_start) END::float8 AS "hoursPerAcre",
               ${fleetSize} AS "mostMachines", ${toolCounts} AS "mostTools"
        FROM rental_service
        ORDER BY is_take_home ASC, id ASC`,
  );
}

function resolveCallTime(calledAt: string | undefined): Date {
  const now = new Date();
  if (!calledAt) return now;
  const parsed = new Date(calledAt);
  if (Number.isNaN(parsed.getTime())) {
    throw new AppError(400, "BAD_CALL_TIME", "Enter a valid call time.", { calledAt: "fieldErrors.dateTime" });
  }
  if (parsed.getTime() > now.getTime() + 5 * 60_000) {
    throw new AppError(400, "BAD_CALL_TIME", "The call time cannot be in the future.", { calledAt: "fieldErrors.future" });
  }
  if (parsed.getTime() < now.getTime() - MAX_BACKDATE_MS) {
    throw new AppError(400, "BAD_CALL_TIME", "A missed call must be from the last 7 days.", { calledAt: "fieldErrors.week" });
  }
  return parsed;
}

interface RequestBaseRow {
  id: number;
  channel: RequestChannel;
  callerPhone: string;
  farmerId: number | null;
  farmerName: string | null;
  farmerVillageId: number | null;
  farmerVillageName: string | null;
  farmerVillageNameHi: string | null;
  farmerGroupId: number | null;
  groupName: string | null;
  rentalServiceId: number | null;
  serviceName: string | null;
  serviceNameHi: string | null;
  note: string | null;
  hasVoiceNote: boolean;
  receivedAt: string;
  status: "new" | "called_back" | "booked" | "declined";
  handledAt: string | null;
  waitedSeconds: number;
  lastCall: RequestItem["lastCall"];
  asked: LinkRequest | null;
  told: RequestItem["told"];
  booking: RequestItem["booking"];
  declined: RequestItem["declined"];
}

async function attachFields(db: Db, items: RequestBaseRow[]): Promise<RequestItem[]> {
  const farmerIds = Array.from(new Set(items.map((item) => item.farmerId).filter((id): id is number => id !== null)));
  const fieldMap = new Map<number, RequestFieldSummary[]>();
  if (farmerIds.length > 0) {
    const fieldRows = await typedRows<RequestFieldSummary & { farmerId: number }>(
      db,
      sql`SELECT fl.farmer_id AS "farmerId", fl.id, fl.label, fl.village_id AS "villageId",
                 v.name AS "villageName", v.name_hi AS "villageNameHi", fl.area_acres::text AS "areaAcres"
          FROM field fl
          JOIN village v ON v.id = fl.village_id
          WHERE fl.farmer_id IN (${sql.join(farmerIds.map((id) => sql`${id}`), sql`, `)})
          ORDER BY fl.label, fl.id`,
    );
    for (const row of fieldRows) {
      const list = fieldMap.get(row.farmerId) ?? [];
      list.push({
        id: row.id,
        label: row.label,
        villageId: row.villageId,
        villageName: row.villageName,
        villageNameHi: row.villageNameHi,
        areaAcres: row.areaAcres,
      });
      fieldMap.set(row.farmerId, list);
    }
  }
  return items.map((item) => ({
    ...item,
    fields: item.farmerId !== null ? (fieldMap.get(item.farmerId) ?? []) : [],
  }));
}

/** What staff did with a request and can take back. A line that was taken back does not count. */
const callsSql = sql`
  SELECT a.entity_id, count(*) FILTER (WHERE a.action = 'request.no_answer')::int AS tries,
         (array_agg(a.action ORDER BY a.id DESC))[1] AS action,
         (array_agg(coalesce((a.details ->> 'at')::timestamptz, a.at) ORDER BY a.id DESC))[1] AS at
  FROM audit_log a
  WHERE a.entity = 'booking_request' AND a.action IN ('request.no_answer', 'request.call_later', 'request.talked')
    AND NOT EXISTS (SELECT 1 FROM audit_log u WHERE u.entity = 'booking_request' AND u.entity_id = a.entity_id
                    AND u.action = 'request.undone' AND (u.details ->> 'logId')::bigint = a.id)
  GROUP BY a.entity_id`;

const requestSelectSql = sql`
  SELECT br.id, br.channel, br.caller_phone AS "callerPhone",
         coalesce(br.farmer_id, known.id) AS "farmerId",
         coalesce(f.full_name, known.full_name) AS "farmerName",
         coalesce(f.village_id, known.village_id) AS "farmerVillageId",
         v.name AS "farmerVillageName", v.name_hi AS "farmerVillageNameHi",
         br.farmer_group_id AS "farmerGroupId", fg.name AS "groupName",
         br.rental_service_id AS "rentalServiceId",
         rs.name AS "serviceName", rs.name_hi AS "serviceNameHi",
         br.note,
         -- The demo data names sound files that were never made.
         coalesce(br.voice_note_path LIKE 'local:%' OR br.voice_note_path LIKE 'https://%', false) AS "hasVoiceNote",
         to_char(br.received_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "receivedAt",
         br.status,
         to_char(br.handled_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "handledAt",
         greatest(extract(epoch FROM now() - br.received_at), 0)::int AS "waitedSeconds",
         CASE WHEN calls.action IN ('request.no_answer', 'request.call_later') THEN json_build_object(
           'outcome', CASE calls.action WHEN 'request.no_answer' THEN 'no_answer' ELSE 'later' END,
           'at', to_char(calls.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'tries', calls.tries, 'due', calls.at <= now()) END AS "lastCall",
         link.details AS asked,
         CASE WHEN told.details IS NOT NULL THEN (told.details - 'callId') || jsonb_build_object('villageName', tv.name, 'villageNameHi', tv.name_hi) END AS told,
         CASE WHEN br.status = 'booked' THEN (
           SELECT json_build_object('id', k.id, 'status', k.status, 'startsAt',
             (SELECT to_json(min(ms.starts_at + make_interval(mins => ms.travel_minutes::int))) #>> '{}' FROM machine_schedule ms WHERE ms.booking_id = k.id AND NOT ms.is_cancelled))
           FROM booking k WHERE k.booking_request_id = br.id ORDER BY k.id LIMIT 1) END AS booking,
         CASE WHEN br.status = 'declined' THEN (
           SELECT jsonb_build_object('reason', d.details ->> 'reason', 'note', d.details ->> 'note') FROM audit_log d
           WHERE d.entity = 'booking_request' AND d.entity_id = br.id AND d.action = 'request.declined' ORDER BY d.id DESC LIMIT 1) END AS declined
  FROM booking_request br
  LEFT JOIN farmer f ON f.id = br.farmer_id
  LEFT JOIN farmer known ON br.farmer_id IS NULL AND known.phone = br.caller_phone
  LEFT JOIN village v ON v.id = coalesce(f.village_id, known.village_id)
  LEFT JOIN farmer_group fg ON fg.id = br.farmer_group_id
  LEFT JOIN rental_service rs ON rs.id = br.rental_service_id
  LEFT JOIN (SELECT DISTINCT ON (entity_id) entity_id, details FROM audit_log
             WHERE entity = 'booking_request' AND action = 'request.from_link' ORDER BY entity_id, id DESC) link ON link.entity_id = br.id
  LEFT JOIN (SELECT DISTINCT ON (entity_id) entity_id, details FROM audit_log
             WHERE entity = 'booking_request' AND action = 'request.from_phone' AND details ? 'confirmed' ORDER BY entity_id, id DESC) told ON told.entity_id = br.id
  LEFT JOIN village tv ON tv.id = (told.details ->> 'villageId')::int
  LEFT JOIN (${callsSql}) calls ON calls.entity_id = br.id
  LEFT JOIN (SELECT entity_id, max(at) AS at FROM audit_log
             WHERE entity = 'booking_request' AND action IN ('request.created', 'request.from_link', 'request.merged') GROUP BY entity_id) came ON came.entity_id = br.id
`;

export async function listRequests(db: Db, query: RequestListQuery): Promise<RequestPage> {
  const filters = [sql`true`];
  const isLink = sql`EXISTS (SELECT 1 FROM audit_log l WHERE l.entity = 'booking_request' AND l.entity_id = br.id AND l.action = 'request.from_link')`;
  if (query.channel === "link") filters.push(isLink);
  // The database calls these phone calls too, but nobody called.
  else if (query.channel === "call") filters.push(sql`br.channel = 'call' AND NOT ${isLink}`);
  else if (query.channel) filters.push(sql`br.channel = ${query.channel}::request_channel`);
  if (query.search) {
    const text = `%${escapeLike(query.search)}%`;
    const digits = query.search.replace(/\D/g, "");
    filters.push(sql`(EXISTS (SELECT 1 FROM farmer s WHERE (s.id = br.farmer_id OR (br.farmer_id IS NULL AND s.phone = br.caller_phone)) AND s.full_name ILIKE ${text})
      OR EXISTS (SELECT 1 FROM audit_log p WHERE p.entity = 'booking_request' AND p.entity_id = br.id AND p.action = 'request.from_phone' AND p.details ->> 'fullName' ILIKE ${text})
      ${digits ? sql`OR br.caller_phone LIKE ${`%${digits}%`}` : sql``})`);
  }
  const where = sql.join(filters, sql` AND `);

  const orderBy =
    query.status === "booked" || query.status === "declined"
      ? sql`ORDER BY br.handled_at DESC NULLS LAST, br.id DESC`
      // The newest first, also when the same farmer calls again. Sample requests have no log and some have a time later today,
      // so they come after the real ones. Someone who asked to be called later waits at the end until then.
      : sql`ORDER BY (calls.action = 'request.call_later' AND calls.at > now()) IS TRUE, came.at DESC NULLS LAST, br.received_at DESC, br.id DESC`;

  const counts: Record<RequestStatus, number> = { new: 0, called_back: 0, booked: 0, declined: 0 };
  for (const row of await rows<{ status: RequestStatus; count: number }>(db, sql`SELECT br.status, count(*)::int AS count FROM booking_request br WHERE ${where} GROUP BY br.status`)) counts[row.status] = row.count;
  const total = counts[query.status];
  const page = Math.min(query.page, Math.max(1, Math.ceil(total / query.pageSize)));
  const base = await typedRows<RequestBaseRow>(
    db,
    sql`${requestSelectSql}
        WHERE br.status = ${query.status}::request_status AND ${where}
        ${orderBy}
        LIMIT ${query.pageSize} OFFSET ${(page - 1) * query.pageSize}`,
  );
  return { items: await attachFields(db, base), total, counts, page };
}

export async function getRequestById(db: Db, id: number): Promise<RequestItem | null> {
  const [row] = await typedRows<RequestBaseRow>(db, sql`${requestSelectSql} WHERE br.id = ${id}`);
  if (!row) return null;
  const [item] = await attachFields(db, [row]);
  return item!;
}

/** Logs a contact, merging repeats from the same phone & channel while still `new` so earliest time wins. */
export async function logRequest(
  tx: Tx,
  input: RequestCreateInput,
  // Nobody, when the phone line took the call.
  actor: { id: number | null },
): Promise<{ id: number; merged: boolean }> {
  const receivedAt = resolveCallTime(input.calledAt);

  if (input.rentalServiceId) {
    const [svc] = await rows<{ id: number }>(tx, sql`SELECT id FROM rental_service WHERE id = ${input.rentalServiceId}`);
    if (!svc) throw new AppError(400, "BAD_SERVICE", "Choose a service from the list.", { rentalServiceId: "fieldErrors.choose" });
  }
  if (input.farmerGroupId) {
    const [grp] = await rows<{ id: number }>(tx, sql`SELECT id FROM farmer_group WHERE id = ${input.farmerGroupId}`);
    if (!grp) throw new AppError(400, "BAD_GROUP", "Choose a group from the list.", { farmerGroupId: "fieldErrors.choose" });
  }

  // Serialise concurrent calls from the same phone number.
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`booking_request:${input.callerPhone}`}))`);

  const [known] = await rows<{ id: number }>(tx, sql`SELECT id FROM farmer WHERE phone = ${input.callerPhone}`);

  if (MERGEABLE_CHANNELS.includes(input.channel)) {
    const [open] = await rows<{ id: number; note: string | null; rentalServiceId: number | null }>(
      tx,
      sql`SELECT id, note, rental_service_id AS "rentalServiceId"
          FROM booking_request
          WHERE caller_phone = ${input.callerPhone}
            AND status = 'new'
            AND channel = ${input.channel}::request_channel
            -- What a farmer asked on their own link stays its own request.
            AND NOT EXISTS (SELECT 1 FROM audit_log a WHERE a.entity = 'booking_request' AND a.entity_id = booking_request.id AND a.action = 'request.from_link')
            -- A request keeps one recording, so a second voice note is a request of its own.
            AND (channel <> 'whatsapp_voice' OR voice_note_path IS NULL)
            ${
              input.rentalServiceId === undefined
                ? sql``
                : sql`AND (rental_service_id IS NULL OR rental_service_id = ${input.rentalServiceId})`
            }
          ORDER BY received_at ASC, id ASC
          LIMIT 1
          FOR UPDATE`,
    );
    if (open) {
      const mergedNote = input.note ? [open.note, input.note].filter(Boolean).join("\n") : open.note;
      await tx.execute(sql`UPDATE booking_request
        SET received_at = least(received_at, ${receivedAt.toISOString()}::timestamptz),
            note = ${mergedNote},
            rental_service_id = coalesce(rental_service_id, ${input.rentalServiceId ?? null}::smallint),
            farmer_id = coalesce(farmer_id, ${known?.id ?? null}::bigint)
        WHERE id = ${open.id}`);
      await audit(tx, actor, "request.merged", "booking_request", open.id, { channel: input.channel });
      return { id: open.id, merged: true };
    }
  }

  const [created] = await rows<{ id: number }>(
    tx,
    sql`INSERT INTO booking_request (channel, caller_phone, farmer_id, farmer_group_id, rental_service_id, note, received_at)
        VALUES (${input.channel}::request_channel, ${input.callerPhone}, ${known?.id ?? null},
                ${input.farmerGroupId ?? null}, ${input.rentalServiceId ?? null}, ${input.note ?? null},
                ${receivedAt.toISOString()}::timestamptz)
        RETURNING id`,
  );
  const id = created!.id;
  await audit(tx, actor, "request.created", "booking_request", id, { channel: input.channel });
  return { id, merged: false };
}

export async function markCalledBack(tx: Tx, id: number, input: CallBackInput, actor: Actor): Promise<void> {
  const [request] = await rows<{ id: number; status: string; callerPhone: string; farmerId: number | null; farmerGroupId: number | null }>(
    tx,
    sql`SELECT id, status, caller_phone AS "callerPhone", farmer_id AS "farmerId", farmer_group_id AS "farmerGroupId"
        FROM booking_request
        WHERE id = ${id}
        FOR UPDATE`,
  );
  if (!request) throw new AppError(404, "NOT_FOUND", "Request not found.");
  if (request.status !== "new") {
    throw new AppError(409, "REQUEST_HANDLED", "This request has already been handled.");
  }

  let farmerId = request.farmerId;
  if (farmerId === null) {
    const [known] = await rows<{ id: number }>(tx, sql`SELECT id FROM farmer WHERE phone = ${request.callerPhone}`);
    farmerId = known?.id ?? null;
  }
  if (farmerId === null) {
    if (!input.fullName || !input.villageId) {
      throw new AppError(400, "FARMER_NEEDED", "This number is not saved yet. Enter the farmer's name and village.", {
        fullName: "fieldErrors.farmerName",
        villageId: "fieldErrors.choose",
      });
    }
    const created = await createFarmer(
      tx,
      {
        fullName: input.fullName,
        phone: request.callerPhone,
        villageId: input.villageId,
        farmerGroupId: input.farmerGroupId ?? request.farmerGroupId ?? null,
        preferredLanguage: "hi",
      },
      actor,
    );
    farmerId = created.id;
  }

  await tx.execute(sql`UPDATE booking_request
    SET status = 'called_back', farmer_id = ${farmerId}, handled_by = ${actor.id}, handled_at = now()
    WHERE id = ${id}`);
  await audit(tx, actor, "request.called_back", "booking_request", id, { farmerId });
}

const UNDOABLE = { "request.no_answer": null, "request.call_later": null, "request.talked": "called_back", "request.declined": "declined" } as const;

/** An open request, locked. Booked and declined ones are done. */
async function lockOpen(tx: Tx, id: number) {
  const [request] = await rows<{ status: RequestStatus; note: string | null }>(tx, sql`SELECT status, note FROM booking_request WHERE id = ${id} FOR UPDATE`);
  if (!request) throw new AppError(404, "NOT_FOUND", "Request not found.");
  if (request.status === "booked" || request.status === "declined") {
    throw new AppError(409, "REQUEST_HANDLED", "This request has already been handled.");
  }
  return request;
}

/** Writes down what was done, with what it was before, and returns the line so that it can be taken back. */
async function record(tx: Tx, actor: Actor, action: keyof typeof UNDOABLE, id: number, details: object): Promise<{ logId: number }> {
  await audit(tx, actor, action, "booking_request", id, details);
  const [line] = await rows<{ id: number }>(tx, sql`SELECT max(id)::int AS id FROM audit_log WHERE entity = 'booking_request' AND entity_id = ${id} AND action = ${action}`);
  return { logId: line!.id };
}

/** How a call ended. Only a farmer who was reached moves on. The others stay where they are in the list. */
export async function logCall(tx: Tx, id: number, input: CallOutcome, actor: Actor): Promise<{ logId: number }> {
  const { status } = await lockOpen(tx, id);
  if (input.outcome === "no_answer") return record(tx, actor, "request.no_answer", id, { from: status });
  if (input.outcome === "later") {
    const wait = Date.parse(input.at) - Date.now();
    if (wait <= 0 || wait > MAX_BACKDATE_MS) throw new AppError(400, "BAD_TIME", "Choose a time in the next 7 days.");
    return record(tx, actor, "request.call_later", id, { from: status, at: input.at });
  }
  await tx.execute(sql`UPDATE booking_request SET status = 'called_back', handled_by = ${actor.id}, handled_at = now() WHERE id = ${id}`);
  return record(tx, actor, "request.talked", id, { from: status });
}

export async function declineRequest(tx: Tx, id: number, input: DeclineRequestInput, actor: Actor): Promise<{ logId: number }> {
  const request = await lockOpen(tx, id);
  const combinedNote = [request.note, `Declined: ${input.note}`].filter(Boolean).join("\n");
  await tx.execute(sql`UPDATE booking_request
    SET status = 'declined', note = ${combinedNote}, handled_by = ${actor.id}, handled_at = now()
    WHERE id = ${id}`);
  return record(tx, actor, "request.declined", id, { reason: input.note, from: request.status, note: request.note });
}

/** Takes the last step back, if nobody did anything with the request after it. */
export async function undoRequest(tx: Tx, id: number, logId: number, actor: Actor): Promise<void> {
  const [request] = await rows<{ status: RequestStatus }>(tx, sql`SELECT status FROM booking_request WHERE id = ${id} FOR UPDATE`);
  if (!request) throw new AppError(404, "NOT_FOUND", "Request not found.");
  const [last] = await rows<{ id: number; action: string; details: { from?: RequestStatus; note?: string | null } }>(
    tx,
    sql`SELECT id::int AS id, action, details FROM audit_log WHERE entity = 'booking_request' AND entity_id = ${id}
          AND action <> 'request.voice_note_attached' ORDER BY id DESC LIMIT 1`,
  );
  const from = last?.details.from;
  if (!last || last.id !== logId || !from || !(last.action in UNDOABLE) || request.status !== (UNDOABLE[last.action as keyof typeof UNDOABLE] ?? from)) {
    throw new AppError(409, "REQUEST_HANDLED", "This request has already been handled.");
  }
  await tx.execute(sql`UPDATE booking_request
    SET status = ${from}::request_status,
        handled_by = CASE WHEN ${from} = 'new' THEN NULL ELSE handled_by END,
        handled_at = CASE WHEN ${from} = 'new' THEN NULL ELSE handled_at END
        ${last.action === "request.declined" ? sql`, note = ${last.details.note ?? null}` : sql``}
    WHERE id = ${id}`);
  await audit(tx, actor, "request.undone", "booking_request", id, { logId, action: last.action });
}
