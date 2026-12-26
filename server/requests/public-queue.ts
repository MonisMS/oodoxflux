import "server-only";
import { rows, sql, type Db } from "../db";
import { SOWING_RAIN_MM } from "../rain";
import { indiaDay } from "@/shared/dates";

export type PublicQueueReason =
  | "waiting_for_machine"
  | "waiting_for_rain"
  | "booked_for_date"
  | "moved_by_rain"
  | "moved_by_breakdown"
  | "moved_by_leave";

export interface PublicQueueFilterOption {
  key: string; // e.g. "service:1", "tool:battery_sprayer", "tool:water_pump"
  serviceId: number;
  toolKind: "battery_sprayer" | "water_pump" | null;
  label: string;
  labelHi: string;
}

export interface PublicQueueEntry {
  position: number;
  bookingCode: string;
  villageName: string;
  villageNameHi: string | null;
  preferredDate: string;
  scheduledAt: string | null;
  status: "queued" | "scheduled";
  reason: PublicQueueReason;
  rainMm: number | null;
  movedUp: boolean;
  movedUpReason: string | null;
}

export interface PublicQueueData {
  filters: PublicQueueFilterOption[];
  activeFilter: string;
  entries: PublicQueueEntry[];
  updatedAt: string;
}

type RowOf<T> = T & Record<string, unknown>;
const typedRows = <T>(db: Db, query: ReturnType<typeof sql>) => rows<RowOf<T>>(db, query);

/** Lists public service tabs. Sprayers and pumps are split into separate lists. */
export async function listPublicQueueFilters(db: Db): Promise<PublicQueueFilterOption[]> {
  const services = await typedRows<{ id: number; name: string; nameHi: string; isTakeHome: boolean }>(
    db,
    sql`SELECT id, name, name_hi AS "nameHi", is_take_home AS "isTakeHome"
        FROM rental_service
        ORDER BY is_take_home ASC, id ASC`,
  );
  const filters: PublicQueueFilterOption[] = [];
  for (const s of services) {
    if (s.isTakeHome) {
      filters.push({
        key: `tool:${s.id}:battery_sprayer`,
        serviceId: s.id,
        toolKind: "battery_sprayer",
        label: "Battery Sprayer",
        labelHi: "बैटरी स्प्रेयर",
      });
      filters.push({
        key: `tool:${s.id}:water_pump`,
        serviceId: s.id,
        toolKind: "water_pump",
        label: "Water Pump",
        labelHi: "वॉटर पंप",
      });
    } else {
      filters.push({
        key: `service:${s.id}`,
        serviceId: s.id,
        toolKind: null,
        label: s.name,
        labelHi: s.nameHi,
      });
    }
  }
  return filters;
}

/**
 * Privacy-safe public queue.
 * IMPORTANT: Never select farmer names, phone numbers, field labels, area, or money here.
 */
export async function listPublicQueue(db: Db, requestedFilter?: string): Promise<PublicQueueData> {
  const filters = await listPublicQueueFilters(db);
  const selected = filters.find((f) => f.key === requestedFilter) ?? filters[0];
  if (!selected) {
    return { filters: [], activeFilter: "", entries: [], updatedAt: new Date().toISOString() };
  }

  const today = indiaDay(new Date());
  const year = Number(today.slice(0, 4)) - (today.slice(5, 7) < "06" ? 1 : 0);
  const seasonStart = `${year}-06-01`;

  const rawRows = await typedRows<{
    id: number;
    villageName: string;
    villageNameHi: string | null;
    preferredDate: string;
    status: "queued" | "scheduled";
    serviceCode: string;
    crop: string | null;
    queuePriority: number;
    queueOverrideReason: string | null;
    scheduledAt: string | null;
    replanCause: "rain" | "breakdown" | "leave" | null;
    rainMm: number;
  }>(
    db,
    sql`SELECT b.id,
               v.name AS "villageName",
               v.name_hi AS "villageNameHi",
               b.preferred_date::text AS "preferredDate",
               b.status,
               rs.code AS "serviceCode",
               b.crop,
               b.queue_priority AS "queuePriority",
               b.queue_override_reason AS "queueOverrideReason",
               (SELECT min(ms.starts_at + make_interval(mins => ms.travel_minutes::int))::text
                FROM machine_schedule ms
                WHERE ms.booking_id = b.id AND ms.kind = 'job' AND NOT ms.is_cancelled) AS "scheduledAt",
               (SELECT rp.cause
                FROM replan_item ri
                JOIN replan rp ON rp.id = ri.replan_id
                WHERE ri.booking_id = b.id AND ri.result IN ('moved', 'queued')
                ORDER BY ri.id DESC LIMIT 1) AS "replanCause",
               (SELECT coalesce(sum(rf.mm), 0)::float8
                FROM rainfall rf
                WHERE rf.village_id = v.id
                  AND rf.rained_on BETWEEN ${seasonStart}::date AND ${today}::date) AS "rainMm"
        FROM booking b
        JOIN rental_service rs ON rs.id = b.rental_service_id
        JOIN farmer f ON f.id = b.farmer_id
        LEFT JOIN field fl ON fl.id = b.field_id
        JOIN village v ON v.id = coalesce(fl.village_id, f.village_id)
        WHERE b.status IN ('queued', 'scheduled')
          AND b.rental_service_id = ${selected.serviceId}
          ${
            selected.toolKind === null
              ? sql`AND b.tool_kind IS NULL`
              : sql`AND b.tool_kind = ${selected.toolKind}::tool_kind`
          }
        ORDER BY
          CASE WHEN b.status = 'queued' THEN 0 ELSE 1 END,
          b.queue_priority DESC,
          b.queued_at ASC,
          b.id ASC
        LIMIT 100`,
  );

  const entries: PublicQueueEntry[] = rawRows.map((row, idx) => {
    let reason: PublicQueueReason;
    let rainMm: number | null = null;
    if (row.replanCause === "rain") {
      reason = "moved_by_rain";
    } else if (row.replanCause === "breakdown") {
      reason = "moved_by_breakdown";
    } else if (row.replanCause === "leave") {
      reason = "moved_by_leave";
    } else if (row.status === "scheduled") {
      reason = "booked_for_date";
    } else if (row.serviceCode === "seed_drill" && row.crop === "soybean" && row.rainMm < SOWING_RAIN_MM) {
      reason = "waiting_for_rain";
      rainMm = Math.round(row.rainMm * 10) / 10;
    } else {
      reason = "waiting_for_machine";
    }

    return {
      position: idx + 1,
      bookingCode: `DHR-${String(row.id).padStart(4, "0")}`,
      villageName: row.villageName,
      villageNameHi: row.villageNameHi,
      preferredDate: row.preferredDate,
      scheduledAt: row.scheduledAt,
      status: row.status,
      reason,
      rainMm,
      movedUp: row.queuePriority > 0,
      movedUpReason: row.queuePriority > 0 ? row.queueOverrideReason : null,
    };
  });

  return {
    filters,
    activeFilter: selected.key,
    entries,
    updatedAt: new Date().toISOString(),
  };
}
