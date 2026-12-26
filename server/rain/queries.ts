import "server-only";
import { rows, sql, type Db, type Tx } from "../db";
import { AppError } from "../errors";
import { audit, type Actor } from "../scheduling/bookings";
import { isEstimate } from "./auto";
import { SOWING_RAIN_MM, type rainTotal as _rainTotal } from "./index";
import { indiaDay } from "@/shared/dates";
import type { RainfallLogItem, RainEntryInput, VillageRainSummary } from "@/shared/schemas/rain";

export { SOWING_RAIN_MM };
export type RainTotalFn = typeof _rainTotal;

type RowOf<T> = T & Record<string, unknown>;
const typedRows = <T>(db: Db, query: ReturnType<typeof sql>) => rows<RowOf<T>>(db, query);

export function seasonStart(day: string): string {
  const year = Number(day.slice(0, 4)) - (day.slice(5, 7) < "06" ? 1 : 0);
  return `${year}-06-01`;
}

export async function listVillageRain(db: Db, asOfDay: string): Promise<VillageRainSummary[]> {
  const start = seasonStart(asOfDay);
  const data = await typedRows<{
    villageId: number;
    villageName: string;
    villageNameHi: string | null;
    latitude: number; longitude: number;
    districtName: string;
    totalMm: number;
    readyForSowing: boolean;
    lastRainedOn: string | null;
    lastMm: number | null;
    estimatedMm: number;
  }>(
    db,
    sql`SELECT v.id AS "villageId", v.name AS "villageName", v.name_hi AS "villageNameHi",
               d.name AS "districtName", v.latitude::float8 AS latitude, v.longitude::float8 AS longitude,
               round(coalesce(sum(r.mm), 0), 1)::float8 AS "totalMm",
               (coalesce(sum(r.mm), 0) >= ${SOWING_RAIN_MM}) AS "readyForSowing",
               round(coalesce(sum(r.mm) FILTER (WHERE ${isEstimate}), 0), 1)::float8 AS "estimatedMm",
               last_r."lastRainedOn",
               last_r."lastMm"
        FROM village v
        JOIN district d ON d.id = v.district_id
        LEFT JOIN rainfall r ON r.village_id = v.id AND r.rained_on BETWEEN ${start}::date AND ${asOfDay}::date
        LEFT JOIN LATERAL (
          SELECT r2.rained_on::text AS "lastRainedOn", r2.mm::float8 AS "lastMm"
          FROM rainfall r2
          WHERE r2.village_id = v.id AND r2.rained_on BETWEEN ${start}::date AND ${asOfDay}::date
          ORDER BY r2.rained_on DESC
          LIMIT 1
        ) last_r ON true
        GROUP BY v.id, v.name, v.name_hi, d.name, last_r."lastRainedOn", last_r."lastMm"
        ORDER BY v.name, v.id`,
  );
  return data.map((row) => ({
    ...row,
    totalMm: row.totalMm,
    targetMm: SOWING_RAIN_MM,
    readyForSowing: Boolean(row.readyForSowing),
  }));
}

export async function listRecentRainfall(db: Db): Promise<RainfallLogItem[]> {
  return typedRows<RainfallLogItem>(
    db,
    sql`SELECT r.village_id AS "villageId", v.name AS "villageName", v.name_hi AS "villageNameHi",
               r.rained_on::text AS "rainedOn", r.mm::float8 AS mm, ${isEstimate} AS estimate
        FROM rainfall r
        JOIN village v ON v.id = r.village_id
        ORDER BY r.rained_on DESC, v.name ASC
        LIMIT 30`,
  );
}

/** Inserts or updates the rainfall reading for a village and date. */
export async function recordRainfall(tx: Tx, input: RainEntryInput, actor: Actor): Promise<{ updated: boolean }> {
  const today = indiaDay(new Date());
  if (input.rainedOn > today) {
    throw new AppError(400, "FUTURE_DATE", "Rainfall date cannot be in the future.", { rainedOn: "fieldErrors.future" });
  }
  if (input.rainedOn < seasonStart(today)) {
    throw new AppError(400, "CHECK_FORM", "Choose a date on or after the season start (1 June).", { rainedOn: "fieldErrors.seasonStart" });
  }
  const [village] = await rows<{ id: number }>(tx, sql`SELECT id FROM village WHERE id = ${input.villageId}`);
  if (!village) {
    throw new AppError(400, "BAD_VILLAGE", "Choose a village from the list.", { villageId: "fieldErrors.choose" });
  }
  const [existing] = await rows<{ mm: string }>(
    tx,
    sql`SELECT mm::text AS mm FROM rainfall WHERE village_id = ${input.villageId} AND rained_on = ${input.rainedOn}::date FOR UPDATE`,
  );
  const roundedMm = Math.round(input.mm * 10) / 10;
  await tx.execute(sql`
    INSERT INTO rainfall (village_id, rained_on, mm, entered_by, entered_at)
    VALUES (${input.villageId}, ${input.rainedOn}::date, ${roundedMm}, ${actor.id}, now())
    ON CONFLICT (village_id, rained_on)
    DO UPDATE SET mm = EXCLUDED.mm, entered_by = EXCLUDED.entered_by, entered_at = now()
  `);
  await audit(tx, actor, existing ? "rainfall.updated" : "rainfall.recorded", "village", input.villageId, {
    rainedOn: input.rainedOn,
    mm: roundedMm,
    previousMm: existing?.mm ?? null,
  });
  return { updated: Boolean(existing) };
}
