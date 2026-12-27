import "server-only";
import { rows, sql, type Db, type Tx } from "../db";

type RowOf<T> = T & Record<string, unknown>;
const typedRows = <T>(db: Db, query: ReturnType<typeof sql>) => rows<RowOf<T>>(db, query);
import { AppError } from "../errors";
import { moneyOf } from "../billing";
import { farmerLink } from "./link";
import { isUniqueViolation } from "./pg-errors";
import { audit, type Actor } from "../scheduling/bookings";
import { lockSchedule } from "../scheduling/calendar";
import { toAcres } from "@/shared/format";
import {
  MAX_FIELD_ACRES,
  type DistrictItem,
  type FarmerAbout,
  type FarmerBookingItem,
  type FarmerCreateInput,
  type FarmerListItem,
  type FarmerListQuery,
  type FarmerLookupResult,
  type FarmerProfile,
  type FarmerToolOut,
  type FarmerUpdateInput,
  type FieldCreateInput,
  type FieldItem,
  type FieldSizeInput,
  type GroupOption,
  type VillageItem,
} from "@/shared/schemas/farmers";

const PROFILE_ROW_LIMIT = 200;

// LIKE treats % and _ as wildcards; escape them so searches match literally.
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (character) => `\\${character}`);
}

export async function listDistricts(db: Db): Promise<DistrictItem[]> {
  return typedRows<DistrictItem>(
    db,
    sql`SELECT id, name, acres_per_bigha::text AS "acresPerBigha"
        FROM district
        ORDER BY name`,
  );
}

export async function listVillages(db: Db, q?: string): Promise<VillageItem[]> {
  const pattern = q ? `%${escapeLike(q)}%` : null;
  return typedRows<VillageItem>(
    db,
    sql`SELECT v.id, v.name, v.name_hi AS "nameHi", v.district_id AS "districtId",
               d.name AS "districtName", d.acres_per_bigha::text AS "acresPerBigha"
        FROM village v
        JOIN district d ON d.id = v.district_id
        ${pattern ? sql`WHERE v.name ILIKE ${pattern} OR coalesce(v.name_hi, '') ILIKE ${pattern} OR d.name ILIKE ${pattern}` : sql``}
        ORDER BY v.name, v.id`,
  );
}

export async function listGroupOptions(db: Db): Promise<GroupOption[]> {
  return typedRows<GroupOption>(
    db,
    sql`SELECT id, name, village_id AS "villageId"
        FROM farmer_group
        ORDER BY name, id`,
  );
}

export async function listFarmers(
  db: Db,
  query: FarmerListQuery,
): Promise<{ items: FarmerListItem[]; total: number }> {
  const where = [
    query.villageId !== undefined ? sql`f.village_id = ${query.villageId}` : null,
    query.q
      ? (() => {
          const text = escapeLike(query.q);
          return sql`(f.full_name ILIKE ${`%${text}%`} OR f.phone LIKE ${`%${text}%`} OR v.name ILIKE ${`%${text}%`} OR coalesce(v.name_hi, '') ILIKE ${`%${text}%`})`;
        })()
      : null,
  ].filter((part): part is NonNullable<typeof part> => part !== null);

  const filterSql = where.length > 0 ? sql`WHERE ${sql.join(where, sql` AND `)}` : sql``;
  // Someone who types "ra" means Ramesh first, then a surname with Ra, then a village.
  const orderSql = query.sort === "match" && query.q
    ? sql`ORDER BY CASE WHEN f.full_name ILIKE ${`${escapeLike(query.q)}%`} OR f.phone LIKE ${`${escapeLike(query.q)}%`} THEN 0
        WHEN f.full_name ILIKE ${`% ${escapeLike(query.q)}%`} THEN 1
        WHEN v.name ILIKE ${`${escapeLike(query.q)}%`} OR v.name_hi ILIKE ${`${escapeLike(query.q)}%`} THEN 2 ELSE 3 END, f.full_name, f.id`
    : query.sort === "owes" ? sql`ORDER BY coalesce((SELECT fb.balance_due FROM farmer_balance fb WHERE fb.farmer_id = f.id), 0) DESC, f.full_name, f.id`
    : query.sort === "newest" ? sql`ORDER BY f.created_at DESC, f.id DESC` : sql`ORDER BY f.full_name ASC, f.id ASC`;
  const offset = (query.page - 1) * query.pageSize;

  const [items, countRows] = await Promise.all([
    typedRows<FarmerListItem>(
      db,
      sql`SELECT f.id, f.full_name AS "fullName", f.phone, f.village_id AS "villageId",
                 v.name AS "villageName", v.name_hi AS "villageNameHi",
                 f.farmer_group_id AS "farmerGroupId", fg.name AS "groupName",
                 coalesce((SELECT fb.balance_due FROM farmer_balance fb WHERE fb.farmer_id = f.id), 0)::text AS due
          FROM farmer f
          JOIN village v ON v.id = f.village_id
          LEFT JOIN farmer_group fg ON fg.id = f.farmer_group_id
          ${filterSql}
          ${orderSql}
          LIMIT ${query.pageSize} OFFSET ${offset}`,
    ),
    rows<{ total: number }>(
      db,
      sql`SELECT count(*)::int AS total
          FROM farmer f
          JOIN village v ON v.id = f.village_id
          ${filterSql}`,
    ),
  ]);

  return { items, total: countRows[0]?.total ?? 0 };
}

export async function listFields(db: Db, farmerId: number): Promise<FieldItem[]> {
  return typedRows<FieldItem>(
    db,
    sql`SELECT fl.id, fl.village_id AS "villageId", v.name AS "villageName", v.name_hi AS "villageNameHi",
               d.name AS "districtName", fl.label,
               fl.area_acres::text AS "areaAcres",
               fl.entered_area::text AS "enteredArea",
               fl.entered_unit AS "enteredUnit"
        FROM field fl
        JOIN village v ON v.id = fl.village_id
        JOIN district d ON d.id = v.district_id
        WHERE fl.farmer_id = ${farmerId}
        ORDER BY fl.label, fl.id`,
  );
}

export async function getFarmerProfile(db: Db, id: number): Promise<FarmerProfile | null> {
  const [base] = await rows<{
    id: number;
    fullName: string;
    phone: string;
    villageId: number;
    villageName: string;
    villageNameHi: string | null;
    farmerGroupId: number | null;
    groupName: string | null;
    preferredLanguage: "hi" | "en";
    createdAt: string;
  }>(
    db,
    sql`SELECT f.id, f.full_name AS "fullName", f.phone, f.village_id AS "villageId",
               v.name AS "villageName", v.name_hi AS "villageNameHi",
               f.farmer_group_id AS "farmerGroupId", fg.name AS "groupName",
               f.preferred_language AS "preferredLanguage",
               to_char(f.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt"
        FROM farmer f
        JOIN village v ON v.id = f.village_id
        LEFT JOIN farmer_group fg ON fg.id = f.farmer_group_id
        WHERE f.id = ${id}`,
  );
  if (!base) return null;

  const [fields, khataRows, bookingCountRows, recentBookings, toolsOut] = await Promise.all([
    listFields(db, id),
    rows<{ totalBilled: string; totalPaid: string; balanceDue: string; oldestDueOn: string | null }>(
      db,
      sql`SELECT round(total_billed, 2)::text AS "totalBilled",
                 round(total_paid, 2)::text AS "totalPaid",
                 round(balance_due, 2)::text AS "balanceDue",
                 oldest_due_on::text AS "oldestDueOn"
          FROM farmer_balance
          WHERE farmer_id = ${id}`,
    ),
    rows<{ total: number }>(db, sql`SELECT count(*)::int AS total FROM booking WHERE farmer_id = ${id}`),
    typedRows<FarmerBookingItem>(
      db,
      sql`SELECT b.id, rs.name AS "serviceName", rs.name_hi AS "serviceNameHi", b.status,
                 b.preferred_date::text AS "preferredDate", fl.label AS "fieldLabel",
                 b.crop, b.estimated_quantity::text AS "estimatedQuantity",
                 rs.billing_unit AS "billingUnit",
                 (SELECT to_char(min(ms.starts_at + make_interval(mins => coalesce(ms.travel_minutes, 0)::int)) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
                  FROM machine_schedule ms
                  WHERE ms.booking_id = b.id AND ms.kind = 'job' AND NOT ms.is_cancelled) AS "startsAt"
          FROM booking b
          JOIN rental_service rs ON rs.id = b.rental_service_id
          LEFT JOIN field fl ON fl.id = b.field_id
          WHERE b.farmer_id = ${id}
          ORDER BY b.created_at DESC, b.id DESC
          LIMIT ${PROFILE_ROW_LIMIT}`,
    ),
    typedRows<FarmerToolOut>(
      db,
      sql`SELECT tc.id AS "checkoutId", t.code AS "toolCode",
                 to_char(tc.checked_out_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "checkedOutAt",
                 to_char(tc.due_back_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "dueBackAt"
          FROM tool_checkout tc
          JOIN tool t ON t.id = tc.tool_id
          WHERE tc.farmer_id = ${id} AND tc.returned_at IS NULL
          ORDER BY tc.checked_out_at ASC, tc.id ASC
          LIMIT ${PROFILE_ROW_LIMIT}`,
    ),
  ]);

  const khata = khataRows[0] ?? {
    totalBilled: "0.00",
    totalPaid: "0.00",
    balanceDue: "0.00",
    oldestDueOn: null,
  };

  return {
    ...base,
    fields,
    khata,
    bookings: {
      total: bookingCountRows[0]?.total ?? 0,
      recent: recentBookings,
    },
    toolsOut,
  };
}

export async function lookupFarmerByPhone(db: Db, phone: string): Promise<FarmerLookupResult> {
  const [farmer] = await rows<{
    id: number;
    fullName: string;
    phone: string;
    villageId: number;
    villageName: string;
    villageNameHi: string | null;
    farmerGroupId: number | null;
    groupName: string | null;
    preferredLanguage: "hi" | "en";
  }>(
    db,
    sql`SELECT f.id, f.full_name AS "fullName", f.phone, f.village_id AS "villageId",
               v.name AS "villageName", v.name_hi AS "villageNameHi",
               f.farmer_group_id AS "farmerGroupId", fg.name AS "groupName",
               f.preferred_language AS "preferredLanguage"
        FROM farmer f
        JOIN village v ON v.id = f.village_id
        LEFT JOIN farmer_group fg ON fg.id = f.farmer_group_id
        WHERE f.phone = ${phone}`,
  );
  if (!farmer) return { farmer: null };
  return { farmer: { ...farmer, fields: await listFields(db, farmer.id), about: await aboutFarmer(db, farmer.id, phone) } };
}

async function aboutFarmer(db: Db, id: number, phone: string): Promise<FarmerAbout> {
  const { due, overdueSince } = await moneyOf(db, id);
  const bookings = await rows<FarmerAbout["bookings"][number]>(
    db,
    sql`SELECT b.id, rs.name AS "serviceName", rs.name_hi AS "serviceNameHi", to_json(slot.starts_at) #>> '{}' AS "startsAt"
        FROM booking b JOIN rental_service rs ON rs.id = b.rental_service_id
        CROSS JOIN LATERAL (SELECT min(ms.starts_at + make_interval(mins => ms.travel_minutes::int)) AS starts_at
                            FROM machine_schedule ms WHERE ms.booking_id = b.id AND NOT ms.is_cancelled) slot
        WHERE b.farmer_id = ${id} AND b.status IN ('queued', 'scheduled') ORDER BY slot.starts_at NULLS LAST, b.queued_at, b.id LIMIT 3`,
  );
  // A sarpanch's request is for the whole group, and is answered on the Groups screen.
  const requests = await rows<FarmerAbout["requests"][number]>(
    db,
    sql`SELECT br.id, rs.name AS "serviceName", rs.name_hi AS "serviceNameHi", br.note, to_json(br.received_at) #>> '{}' AS "receivedAt"
        FROM booking_request br LEFT JOIN rental_service rs ON rs.id = br.rental_service_id
        WHERE br.caller_phone = ${phone} AND br.status IN ('new', 'called_back') AND br.channel <> 'group' ORDER BY br.received_at, br.id LIMIT 3`,
  );
  return { due, overdueSince, bookings, requests };
}

export async function createFarmer(tx: Tx, input: FarmerCreateInput, actor: Actor): Promise<{ id: number }> {
  const [village] = await rows<{ id: number }>(tx, sql`SELECT id FROM village WHERE id = ${input.villageId}`);
  if (!village) {
    throw new AppError(400, "BAD_VILLAGE", "Choose a village from the list.", { villageId: "fieldErrors.choose" });
  }
  if (input.farmerGroupId) {
    const [group] = await rows<{ id: number }>(tx, sql`SELECT id FROM farmer_group WHERE id = ${input.farmerGroupId}`);
    if (!group) {
      throw new AppError(400, "BAD_GROUP", "Choose a group from the list.", { farmerGroupId: "fieldErrors.choose" });
    }
  }
  const [existing] = await rows<{ id: number }>(tx, sql`SELECT id FROM farmer WHERE phone = ${input.phone}`);
  if (existing) {
    throw new AppError(409, "PHONE_EXISTS", `A farmer with this phone number is already saved (#${existing.id}).`, {
      phone: "fieldErrors.phoneUsed",
    });
  }
  let created: { id: number } | undefined;
  try {
    [created] = await rows<{ id: number }>(
      tx,
      sql`INSERT INTO farmer (full_name, phone, village_id, farmer_group_id, preferred_language)
          VALUES (${input.fullName}, ${input.phone}, ${input.villageId}, ${input.farmerGroupId ?? null}, ${input.preferredLanguage}::language_code)
          RETURNING id`,
    );
  } catch (error) {
    if (isUniqueViolation(error, "farmer_phone_key")) {
      throw new AppError(409, "PHONE_EXISTS", "A farmer with this phone number is already saved.", {
        phone: "fieldErrors.phoneUsed",
      });
    }
    throw error;
  }
  const id = created!.id;
  await audit(tx, actor, "farmer.created", "farmer", id, { villageId: input.villageId });
  return { id };
}

// Nobody signed in, when the farmer changes it on their own page.
export async function updateFarmer(tx: Tx, id: number, input: FarmerUpdateInput, actor: { id: number | null }): Promise<void> {
  const [current] = await rows<{ id: number; phone: string; linkVersion: number }>(
    tx,
    sql`SELECT id, phone, link_version AS "linkVersion" FROM farmer WHERE id = ${id} FOR UPDATE`,
  );
  if (!current) throw new AppError(404, "NOT_FOUND", "Farmer not found.");

  if (input.villageId !== undefined) {
    const [village] = await rows<{ id: number }>(tx, sql`SELECT id FROM village WHERE id = ${input.villageId}`);
    if (!village) {
      throw new AppError(400, "BAD_VILLAGE", "Choose a village from the list.", { villageId: "fieldErrors.choose" });
    }
  }
  if (input.farmerGroupId !== undefined && input.farmerGroupId !== null) {
    const [group] = await rows<{ id: number }>(tx, sql`SELECT id FROM farmer_group WHERE id = ${input.farmerGroupId}`);
    if (!group) {
      throw new AppError(400, "BAD_GROUP", "Choose a group from the list.", { farmerGroupId: "fieldErrors.choose" });
    }
  }
  const phoneChanged = input.phone !== undefined && input.phone !== current.phone;
  if (phoneChanged) {
    const [dup] = await rows<{ id: number }>(tx, sql`SELECT id FROM farmer WHERE phone = ${input.phone} AND id <> ${id}`);
    if (dup) {
      throw new AppError(409, "PHONE_EXISTS", "Another farmer already has this phone number.", { phone: "fieldErrors.phoneUsed" });
    }
  }

  try {
    await tx.execute(sql`UPDATE farmer SET
        full_name = coalesce(${input.fullName ?? null}, full_name),
        phone = coalesce(${input.phone ?? null}, phone),
        link_version = CASE WHEN ${phoneChanged} THEN link_version + 1 ELSE link_version END,
        village_id = coalesce(${input.villageId ?? null}::int, village_id),
        farmer_group_id = CASE WHEN ${input.farmerGroupId !== undefined} THEN ${input.farmerGroupId ?? null}::int ELSE farmer_group_id END,
        preferred_language = coalesce(${input.preferredLanguage ?? null}::language_code, preferred_language)
      WHERE id = ${id}`);
  } catch (error) {
    if (isUniqueViolation(error, "farmer_phone_key")) {
      throw new AppError(409, "PHONE_EXISTS", "Another farmer already has this phone number.", {
        phone: "fieldErrors.phoneUsed",
      });
    }
    throw error;
  }
  if (phoneChanged) {
    // Messages not sent yet go to the new number, with the link that works now.
    await tx.execute(sql`UPDATE notification_outbox
      SET to_phone = ${input.phone}, body = replace(body, ${farmerLink(id, current.linkVersion)}, ${farmerLink(id, current.linkVersion + 1)})
      WHERE to_phone = ${current.phone} AND status = 'queued' AND template_code NOT IN ('breakdown_alert', 'mechanic_alert')`);
    // Their open requests too, or staff would call the old number and could not book them.
    await tx.execute(sql`UPDATE booking_request SET caller_phone = ${input.phone}
      WHERE farmer_id = ${id} AND caller_phone = ${current.phone} AND status IN ('new', 'called_back')`);
  }

  const changed = Object.entries(input)
    .filter(([, value]) => value !== undefined)
    .map(([key]) => key);
  await audit(tx, actor, "farmer.updated", "farmer", id, { changed, linkRotated: phoneChanged });
}

function acresOf(input: FieldSizeInput, acresPerBigha: string): string {
  let areaAcres: string;
  try {
    areaAcres = toAcres(input.enteredArea, input.enteredUnit, acresPerBigha);
  } catch (error) {
    const message = error instanceof RangeError ? error.message : "Check the field size.";
    throw new AppError(400, "BAD_AREA", message, { enteredArea: message });
  }
  if (Number(areaAcres) > MAX_FIELD_ACRES) {
    const message = `A field can be at most ${MAX_FIELD_ACRES} acres.`;
    throw new AppError(400, "BAD_AREA", message, { enteredArea: message });
  }
  return areaAcres;
}

export async function addField(tx: Tx, farmerId: number, input: FieldCreateInput, actor: Actor): Promise<FieldItem> {
  const [farmer] = await rows<{ id: number }>(tx, sql`SELECT id FROM farmer WHERE id = ${farmerId}`);
  if (!farmer) throw new AppError(404, "NOT_FOUND", "Farmer not found.");

  // Bigha size varies by district, so always read acres_per_bigha from the database.
  const [village] = await rows<{
    id: number;
    name: string;
    nameHi: string | null;
    districtName: string;
    acresPerBigha: string;
  }>(
    tx,
    sql`SELECT v.id, v.name, v.name_hi AS "nameHi", d.name AS "districtName", d.acres_per_bigha::text AS "acresPerBigha"
        FROM village v
        JOIN district d ON d.id = v.district_id
        WHERE v.id = ${input.villageId}`,
  );
  if (!village) {
    throw new AppError(400, "BAD_VILLAGE", "Choose a village from the list.", { villageId: "fieldErrors.choose" });
  }

  const areaAcres = acresOf(input, village.acresPerBigha);

  const [dup] = await rows<{ id: number }>(
    tx,
    sql`SELECT id FROM field WHERE farmer_id = ${farmerId} AND lower(label) = lower(${input.label})`,
  );
  if (dup) {
    throw new AppError(409, "FIELD_EXISTS", "This farmer already has a field with that name.", {
      label: "fieldErrors.exists",
    });
  }

  let created:
    | {
        id: number;
        villageId: number;
        label: string;
        areaAcres: string;
        enteredArea: string;
        enteredUnit: "acre" | "bigha";
      }
    | undefined;
  try {
    [created] = await rows<{
      id: number;
      villageId: number;
      label: string;
      areaAcres: string;
      enteredArea: string;
      enteredUnit: "acre" | "bigha";
    }>(
      tx,
      sql`INSERT INTO field (farmer_id, village_id, label, area_acres, entered_area, entered_unit)
          VALUES (${farmerId}, ${input.villageId}, ${input.label}, ${areaAcres}, ${input.enteredArea}, ${input.enteredUnit}::area_unit)
          RETURNING id, village_id AS "villageId", label, area_acres::text AS "areaAcres",
                    entered_area::text AS "enteredArea", entered_unit AS "enteredUnit"`,
    );
  } catch (error) {
    if (isUniqueViolation(error, "field_farmer_id_label_key")) {
      throw new AppError(409, "FIELD_EXISTS", "This farmer already has a field with that name.", {
        label: "fieldErrors.exists",
      });
    }
    throw error;
  }

  await audit(tx, actor, "field.created", "field", created!.id, {
    farmerId,
    areaAcres,
    enteredArea: input.enteredArea,
    enteredUnit: input.enteredUnit,
  });

  return {
    ...created!,
    villageName: village.name,
    villageNameHi: village.nameHi,
    districtName: village.districtName,
  };
}

/** Corrects a size typed wrong. Jobs still waiting for a time follow it. A job with a time keeps the hours that were promised. */
export async function correctFieldSize(tx: Tx, farmerId: number, fieldId: number, input: FieldSizeInput, actor: Actor): Promise<FieldItem> {
  await lockSchedule(tx);
  const [field] = await rows<{ areaAcres: string; acresPerBigha: string }>(
    tx,
    sql`SELECT fl.area_acres::text AS "areaAcres", d.acres_per_bigha::text AS "acresPerBigha"
        FROM field fl JOIN village v ON v.id = fl.village_id JOIN district d ON d.id = v.district_id
        WHERE fl.id = ${fieldId} AND fl.farmer_id = ${farmerId} FOR UPDATE OF fl`,
  );
  if (!field) throw new AppError(404, "NOT_FOUND", "Field not found.");
  const areaAcres = acresOf(input, field.acresPerBigha);
  await tx.execute(sql`UPDATE field SET area_acres = ${areaAcres}, entered_area = ${input.enteredArea}, entered_unit = ${input.enteredUnit}::area_unit WHERE id = ${fieldId}`);
  // Only those booked for the whole field: a part of it was typed on purpose.
  await tx.execute(sql`UPDATE booking b SET estimated_quantity = ${areaAcres}::numeric FROM rental_service rs
    WHERE rs.id = b.rental_service_id AND rs.billing_unit = 'acre' AND b.field_id = ${fieldId} AND b.status = 'queued' AND b.estimated_quantity = ${field.areaAcres}::numeric`);
  await audit(tx, actor, "field.resized", "field", fieldId, { from: field.areaAcres, to: areaAcres, enteredArea: input.enteredArea, enteredUnit: input.enteredUnit });
  return (await listFields(tx, farmerId)).find((each) => each.id === fieldId)!;
}
