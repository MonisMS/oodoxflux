import "server-only";
import { rows, sql, type Db } from "../db";

/** Soybean is sown only after this much rain, on the agriculture department's advice. */
export const SOWING_RAIN_MM = 100;

/** Rain in a village since the last 1 June, up to and including `day` (2026-06-25), in mm. */
export async function rainTotal(db: Db, villageId: number, day: string): Promise<number> {
  const year = Number(day.slice(0, 4)) - (day.slice(5, 7) < "06" ? 1 : 0);
  const [row] = await rows<{ mm: number }>(
    db,
    sql`SELECT coalesce(sum(mm), 0)::float8 AS mm FROM rainfall
        WHERE village_id = ${villageId} AND rained_on BETWEEN ${`${year}-06-01`}::date AND ${day}::date`,
  );
  return row!.mm;
}
