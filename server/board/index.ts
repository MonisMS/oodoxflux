import "server-only";
import { rows, sql, type Db } from "../db";
import { AppError } from "../errors";
import { BOOKING_NOTE } from "../scheduling/note";
import type { BoardBooking } from "@/shared/schemas/board";

/** One booking for the board: who, where, when, and the machines and operator it has now. */
export async function boardBooking(db: Db, id: number): Promise<BoardBooking> {
  const [booking] = await rows<BoardBooking>(
    db,
    sql`SELECT b.id, b.status, rs.id AS "serviceId", rs.name AS "serviceName", rs.name_hi AS "serviceNameHi",
               v.id AS "villageId", v.name AS "villageName", v.name_hi AS "villageNameHi", fa.id::int AS "farmerId", fa.full_name AS "farmerName", fa.phone AS "farmerPhone",
               fi.label AS "fieldLabel", trim_scale(fi.area_acres)::text AS acres, b.crop, ${BOOKING_NOTE} AS note,
               to_json(slot.starts_at) #>> '{}' AS "startsAt", to_json(slot.ends_at) #>> '{}' AS "endsAt", slot.machines,
               (SELECT json_build_object('id', u.id, 'name', u.full_name, 'phone', u.phone) FROM operator_schedule os JOIN app_user u ON u.id = os.operator_id
                WHERE os.booking_id = b.id AND NOT os.is_cancelled LIMIT 1) AS operator,
               b.status IN ('queued', 'scheduled') AND NOT EXISTS (SELECT 1 FROM job_card jc WHERE jc.booking_id = b.id) AS "canChange"
        FROM booking b JOIN rental_service rs ON rs.id = b.rental_service_id JOIN farmer fa ON fa.id = b.farmer_id
        LEFT JOIN field fi ON fi.id = b.field_id JOIN village v ON v.id = coalesce(fi.village_id, fa.village_id)
        CROSS JOIN LATERAL (
          SELECT min(ms.starts_at + make_interval(mins => ms.travel_minutes::int)) AS starts_at, max(ms.ends_at) AS ends_at,
                 coalesce(json_agg(json_build_object('id', m.id, 'code', m.code, 'typeName', mt.name) ORDER BY m.id), '[]') AS machines
          FROM machine_schedule ms JOIN machine m ON m.id = ms.machine_id JOIN machine_type mt ON mt.id = m.machine_type_id
          WHERE ms.booking_id = b.id AND NOT ms.is_cancelled
        ) slot
        WHERE b.id = ${id}`,
  );
  if (!booking) throw new AppError(404, "NOT_FOUND", "That booking does not exist.");
  return booking;
}
