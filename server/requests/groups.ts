import "server-only";
import { rows, sql, type Db, type Tx } from "../db";
import { AppError } from "../errors";
import { isUniqueViolation } from "../farmers/pg-errors";
import { audit, createBooking, type Actor } from "../scheduling/bookings";
import { lockSchedule } from "../scheduling/calendar";
import type {
  GroupBookingInput,
  GroupBookingResult,
  GroupCreateInput,
  GroupDetailItem,
  GroupFarmerOption,
} from "@/shared/schemas/groups";

type RowOf<T> = T & Record<string, unknown>;
const typedRows = <T>(db: Db, query: ReturnType<typeof sql>) => rows<RowOf<T>>(db, query);

export async function listGroups(db: Db): Promise<GroupDetailItem[]> {
  return typedRows<GroupDetailItem>(
    db,
    sql`SELECT fg.id, fg.name, fg.village_id AS "villageId",
               v.name AS "villageName", v.name_hi AS "villageNameHi",
               fg.leader_farmer_id AS "leaderFarmerId",
               lf.full_name AS "leaderName", lf.phone AS "leaderPhone",
               (SELECT count(*)::int FROM farmer f WHERE f.farmer_group_id = fg.id) AS "memberCount",
               (SELECT count(*)::int FROM rate_card rc WHERE rc.farmer_group_id = fg.id) AS "rateCount"
        FROM farmer_group fg
        JOIN village v ON v.id = fg.village_id
        LEFT JOIN farmer lf ON lf.id = fg.leader_farmer_id
        ORDER BY fg.name, fg.id`,
  );
}

export async function listFarmersForGroups(db: Db): Promise<GroupFarmerOption[]> {
  const [farmers, fields] = await Promise.all([
    typedRows<{
      id: number;
      fullName: string;
      phone: string;
      villageId: number;
      villageName: string;
      farmerGroupId: number | null;
    }>(
      db,
      sql`SELECT f.id, f.full_name AS "fullName", f.phone, f.village_id AS "villageId",
                 v.name AS "villageName", f.farmer_group_id AS "farmerGroupId"
          FROM farmer f
          JOIN village v ON v.id = f.village_id
          ORDER BY f.full_name, f.id`,
    ),
    typedRows<{ farmerId: number; id: number; label: string; areaAcres: string }>(
      db,
      sql`SELECT farmer_id AS "farmerId", id, label, area_acres::text AS "areaAcres"
          FROM field
          ORDER BY label, id`,
    ),
  ]);

  const byFarmer = new Map<number, { id: number; label: string; areaAcres: string }[]>();
  for (const field of fields) {
    const list = byFarmer.get(field.farmerId) ?? [];
    list.push({ id: field.id, label: field.label, areaAcres: field.areaAcres });
    byFarmer.set(field.farmerId, list);
  }

  return farmers.map((f) => ({ ...f, fields: byFarmer.get(f.id) ?? [] }));
}

export async function createGroup(tx: Tx, input: GroupCreateInput, actor: Actor): Promise<{ id: number }> {
  const [village] = await rows<{ id: number }>(tx, sql`SELECT id FROM village WHERE id = ${input.villageId}`);
  if (!village) {
    throw new AppError(400, "BAD_VILLAGE", "Choose a village from the list.", { villageId: "fieldErrors.choose" });
  }
  if (input.leaderFarmerId) {
    const [leader] = await rows<{ id: number }>(tx, sql`SELECT id FROM farmer WHERE id = ${input.leaderFarmerId}`);
    if (!leader) {
      throw new AppError(400, "NOT_FOUND", "Choose a saved farmer as contact person.", { leaderFarmerId: "fieldErrors.choose" });
    }
  }
  const [dup] = await rows<{ id: number }>(
    tx,
    sql`SELECT id FROM farmer_group WHERE village_id = ${input.villageId} AND lower(name) = lower(${input.name})`,
  );
  if (dup) {
    throw new AppError(409, "GROUP_EXISTS", "A group with this name already exists in that village.", { name: "fieldErrors.exists" });
  }

  let created: { id: number } | undefined;
  try {
    [created] = await rows<{ id: number }>(
      tx,
      sql`INSERT INTO farmer_group (name, village_id, leader_farmer_id)
          VALUES (${input.name}, ${input.villageId}, ${input.leaderFarmerId ?? null})
          RETURNING id`,
    );
  } catch (error) {
    if (isUniqueViolation(error, "farmer_group_village_id_name_key")) {
      throw new AppError(409, "GROUP_EXISTS", "A group with this name already exists in that village.", {
        name: "fieldErrors.exists",
      });
    }
    throw error;
  }
  const id = created!.id;
  if (input.leaderFarmerId) {
    await tx.execute(sql`UPDATE farmer SET farmer_group_id = ${id} WHERE id = ${input.leaderFarmerId} AND farmer_group_id IS NULL`);
  }
  await audit(tx, actor, "group.created", "farmer_group", id, { name: input.name, villageId: input.villageId });
  return { id };
}

/** Marks the sarpanch's request as booked and returns when it came, so typing it in later costs the families no place. */
async function takeGroupRequest(tx: Tx, requestId: number, groupId: number, actor: Actor) {
  const [request] = await rows<{ status: string; channel: string; farmer_group_id: number | null; received_at: string; caller_phone: string | null }>(
    tx,
    sql`SELECT status, channel, farmer_group_id, received_at, caller_phone FROM booking_request WHERE id = ${requestId} FOR UPDATE`,
  );
  if (!request) throw new AppError(404, "NOT_FOUND", "That request does not exist.");
  if (request.status === "booked" || request.status === "declined")
    throw new AppError(409, "REQUEST_HANDLED", "That request has already been handled.");
  if (request.channel !== "group" || (request.farmer_group_id !== null && request.farmer_group_id !== groupId))
    throw new AppError(409, "REQUEST_OF_OTHER_GROUP", "That request did not come from this group.");
  await tx.execute(sql`UPDATE booking_request
    SET status = 'booked', farmer_group_id = ${groupId}, handled_by = ${actor.id}, handled_at = now() WHERE id = ${requestId}`);
  return { requestId, receivedAt: request.received_at, callerPhone: request.caller_phone };
}

/**
 * Books every family in one transaction via Monis's createBooking.
 * If any row fails, the whole transaction rolls back and the error points to that row.
 */
export async function bookGroup(
  tx: Tx,
  groupId: number,
  input: GroupBookingInput,
  actor: Actor,
): Promise<GroupBookingResult> {
  const [group] = await rows<{ id: number; name: string }>(tx, sql`SELECT id, name FROM farmer_group WHERE id = ${groupId}`);
  if (!group) throw new AppError(404, "NOT_FOUND", "Farmer group not found.");

  // Check duplicate farmer+field combinations inside the submitted batch before calling createBooking.
  const seen = new Set<string>();
  for (let i = 0; i < input.rows.length; i++) {
    const r = input.rows[i]!;
    const key = `${r.farmerId}:${r.fieldId ?? ""}:${r.toolKind ?? ""}`;
    if (seen.has(key)) {
      throw new AppError(400, "DUPLICATE_ROW", `Row ${i + 1} repeats a family and field already listed above.`, {
        [`rows.${i}.farmerId`]: "fieldErrors.twice",
      });
    }
    seen.add(key);
  }

  // The schedule first, then the farmers, as every other booking does. The other way round, the two block each other.
  await lockSchedule(tx);
  const request = input.requestId ? await takeGroupRequest(tx, input.requestId, groupId, actor) : undefined;
  // Lock distinct farmer rows in ascending ID order to avoid deadlocks under concurrent bookings.
  const distinctFarmerIds = [...new Set(input.rows.map((r) => r.farmerId))].sort((a, b) => a - b);
  const farmerGroupById = new Map<number, number | null>();
  for (const farmerId of distinctFarmerIds) {
    const [farmer] = await rows<{ id: number; farmerGroupId: number | null }>(
      tx,
      sql`SELECT id, farmer_group_id AS "farmerGroupId" FROM farmer WHERE id = ${farmerId} FOR UPDATE`,
    );
    if (farmer) {
      farmerGroupById.set(farmer.id, farmer.farmerGroupId);
    }
  }

  // The sarpanch's call keeps its place in the queue for every family, as one farmer's call does.
  // One booking answers one request: the one staff opened, or else the oldest that fits. The group's others stay open.
  const [asked] = request ? [] : await rows<{ at: string }>(
    tx,
    sql`UPDATE booking_request SET status = 'booked', handled_by = ${actor.id}, handled_at = now()
        WHERE id = (SELECT id FROM booking_request
                    WHERE farmer_group_id = ${groupId} AND channel = 'group' AND status IN ('new', 'called_back')
                      AND (rental_service_id IS NULL OR rental_service_id = ${input.serviceId})
                    ORDER BY rental_service_id NULLS LAST, received_at, id LIMIT 1 FOR UPDATE)
        RETURNING received_at AS at`,
  );
  const askedAt = request?.receivedAt ?? asked?.at;
  const firstAsked = askedAt && new Date(askedAt).toISOString();
  const bookings: GroupBookingResult["bookings"] = [];
  for (let i = 0; i < input.rows.length; i++) {
    const row = input.rows[i]!;
    if (!farmerGroupById.has(row.farmerId)) {
      throw new AppError(400, "NOT_FOUND", `Row ${i + 1}: Choose a saved farmer.`, {
        [`rows.${i}.farmerId`]: "fieldErrors.choose",
      });
    }
    const farmerGroupId = farmerGroupById.get(row.farmerId)!;
    if (farmerGroupId !== null && farmerGroupId !== groupId) {
      throw new AppError(409, "OTHER_GROUP", `Row ${i + 1}: This farmer already belongs to another group.`, {
        [`rows.${i}.farmerId`]: "fieldErrors.otherGroup",
      });
    }
    if (farmerGroupId === null) {
      // If a member has no group yet, attach them to this group so the agreed group rate applies automatically.
      await tx.execute(sql`UPDATE farmer SET farmer_group_id = ${groupId} WHERE id = ${row.farmerId}`);
      farmerGroupById.set(row.farmerId, groupId);
    }
    try {
      const result = await createBooking(
        tx,
        {
          farmerId: row.farmerId,
          serviceId: input.serviceId,
          fieldId: row.fieldId,
          crop: row.crop,
          toolKind: row.toolKind,
          preferredDate: input.preferredDate,
          estimatedQuantity: row.estimatedQuantity,
          bookedByName: input.bookedByName,
          bookedByPhone: input.bookedByPhone ?? (input.bookedByName ? request?.callerPhone ?? undefined : undefined),
        },
        actor,
        firstAsked ? { requestId: request?.requestId ?? null, receivedAt: firstAsked } : undefined,
      );
      bookings.push({
        rowIndex: i,
        farmerId: row.farmerId,
        bookingId: result.id,
        queuePosition: result.queuePosition,
        rate: result.rate,
      });
    } catch (error) {
      if (error instanceof AppError) {
        const prefixedFields: Record<string, string> = {};
        for (const [key, msg] of Object.entries(error.fields)) {
          prefixedFields[`rows.${i}.${key}`] = msg;
        }
        if (Object.keys(prefixedFields).length === 0) {
          prefixedFields[`rows.${i}.farmerId`] = `api.${error.code}`;
        }
        throw new AppError(error.status, error.code, `Row ${i + 1}: ${error.message}`, prefixedFields);
      }
      throw error;
    }
  }

  await audit(tx, actor, "group.booked", "farmer_group", groupId, {
    serviceId: input.serviceId,
    preferredDate: input.preferredDate,
    count: bookings.length,
    requestId: input.requestId ?? null,
  });

  return { groupId, count: bookings.length, bookings };
}
