import "server-only";
import { rows, sql, type Db, type Tx } from "../db";
import { AppError } from "../errors";
import { createFarmer } from "../farmers";
import { audit, type Actor } from "../scheduling/bookings";
import type {
  CallBackInput,
  LinkRequest,
  DeclineRequestInput,
  RequestChannel,
  RequestCreateInput,
  RequestFieldSummary,
  RequestItem,
  RequestListQuery,
  RequestPage,
  ServiceOption,
} from "@/shared/schemas/requests";

type RowOf<T> = T & Record<string, unknown>;
const typedRows = <T>(db: Db, query: ReturnType<typeof sql>) => rows<RowOf<T>>(db, query);

const MERGEABLE_CHANNELS: RequestChannel[] = ["call", "missed_call", "whatsapp_voice", "walk_in"];
const MAX_BACKDATE_MS = 7 * 24 * 3_600_000;

export async function listServiceOptions(db: Db): Promise<ServiceOption[]> {
  return typedRows<ServiceOption>(
    db,
    sql`SELECT id, code, name, name_hi AS "nameHi", billing_unit AS "billingUnit", is_take_home AS "isTakeHome"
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
  asked: LinkRequest | null;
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
         link.details AS asked
  FROM booking_request br
  LEFT JOIN farmer f ON f.id = br.farmer_id
  LEFT JOIN farmer known ON br.farmer_id IS NULL AND known.phone = br.caller_phone
  LEFT JOIN village v ON v.id = coalesce(f.village_id, known.village_id)
  LEFT JOIN farmer_group fg ON fg.id = br.farmer_group_id
  LEFT JOIN rental_service rs ON rs.id = br.rental_service_id
  LEFT JOIN (SELECT DISTINCT ON (entity_id) entity_id, details FROM audit_log
             WHERE entity = 'booking_request' AND action = 'request.from_link' ORDER BY entity_id, id DESC) link ON link.entity_id = br.id
`;

export async function listRequests(db: Db, query: RequestListQuery): Promise<RequestPage> {
  const filters = [sql`br.status = ${query.status}::request_status`];
  if (query.channel) filters.push(sql`br.channel = ${query.channel}::request_channel`);

  const orderBy =
    query.status === "booked" || query.status === "declined"
      ? sql`ORDER BY br.handled_at DESC NULLS LAST, br.id DESC`
      : sql`ORDER BY br.received_at ASC, br.id ASC`;

  const [{ total }] = (await rows<{ total: number }>(db, sql`SELECT count(*)::int AS total FROM booking_request br WHERE ${sql.join(filters, sql` AND `)}`)) as [{ total: number }];
  const page = Math.min(query.page, Math.max(1, Math.ceil(total / query.pageSize)));
  const base = await typedRows<RequestBaseRow>(
    db,
    sql`${requestSelectSql}
        WHERE ${sql.join(filters, sql` AND `)}
        ${orderBy}
        LIMIT ${query.pageSize} OFFSET ${(page - 1) * query.pageSize}`,
  );
  return { items: await attachFields(db, base), total, page };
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
  actor: Actor,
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

export async function declineRequest(tx: Tx, id: number, input: DeclineRequestInput, actor: Actor): Promise<void> {
  const [request] = await rows<{ id: number; status: string; note: string | null }>(
    tx,
    sql`SELECT id, status, note FROM booking_request WHERE id = ${id} FOR UPDATE`,
  );
  if (!request) throw new AppError(404, "NOT_FOUND", "Request not found.");
  if (request.status === "booked" || request.status === "declined") {
    throw new AppError(409, "REQUEST_HANDLED", "This request has already been handled.");
  }
  const combinedNote = [request.note, `Declined: ${input.note}`].filter(Boolean).join("\n");
  await tx.execute(sql`UPDATE booking_request
    SET status = 'declined', note = ${combinedNote}, handled_by = ${actor.id}, handled_at = now()
    WHERE id = ${id}`);
  await audit(tx, actor, "request.declined", "booking_request", id, { reason: input.note });
}
