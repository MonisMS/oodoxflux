import "server-only";
import { rows, sql, type Db } from "../db";
import type { DieselCheck, DieselMachine } from "@/shared/schemas/business";

// Diesel put in is compared with the hours the engine ran, and each machine only with its own usual.
// A tank is not empty when it is filled, so one fill says little: what counts is litres over several fills together,
// from meter to meter. The first fill of a stretch has no hours before it, so its litres are left out.

/** ASSUMPTION: the last 4 fills together, more than 25% above the usual of the fills before them, is worth a look. */
const RECENT = 4;
const ABOVE = 1.25;
/** Fewer fills than this before them, and there is no "usual" yet. */
const ENOUGH = 6;
/** ASSUMPTION: a second fill on one job after less than an hour of engine time is worth a look, for this many days. */
const CLOSE_HOURS = 1;
const LOOK_BACK_DAYS = 14;

export async function dieselCheck(db: Db): Promise<DieselCheck> {
  const machines = await rows<DieselMachine>(
    db,
    sql`WITH step AS (
          SELECT machine_id, litres, filled_at, engine_hours_at_fill - lag(engine_hours_at_fill) OVER w AS hours, row_number() OVER (PARTITION BY machine_id ORDER BY filled_at DESC, id DESC) AS back
          FROM fuel_log WINDOW w AS (PARTITION BY machine_id ORDER BY filled_at, id)
        ), rate AS (
          SELECT machine_id, max(filled_at) AS last_fill,
                 count(*) FILTER (WHERE back > ${RECENT} AND hours > 0) AS before,
                 sum(litres) FILTER (WHERE back > ${RECENT} AND hours > 0) / nullif(sum(hours) FILTER (WHERE back > ${RECENT} AND hours > 0), 0) AS usual,
                 sum(litres) FILTER (WHERE back <= ${RECENT} AND hours > 0) / nullif(sum(hours) FILTER (WHERE back <= ${RECENT} AND hours > 0), 0) AS recent
          FROM step GROUP BY machine_id
        )
        SELECT m.code, mt.name AS type, CASE WHEN r.before >= ${ENOUGH} THEN round(r.usual, 1) END::float8 AS usual, round(r.recent, 1)::float8 AS recent,
               to_json(r.last_fill) #>> '{}' AS "lastFill", coalesce(r.before >= ${ENOUGH} AND r.recent > r.usual * ${ABOVE}::numeric, false) AS high
        FROM rate r JOIN machine m ON m.id = r.machine_id JOIN machine_type mt ON mt.id = m.machine_type_id
        WHERE m.status <> 'retired' ORDER BY high DESC, r.recent / nullif(r.usual, 0) DESC NULLS LAST, m.code`,
  );
  const close = await rows<DieselCheck["close"][number]>(
    db,
    sql`SELECT code, at, operator, litres, "litresBefore", hours FROM (
          SELECT m.code, to_json(f.filled_at) #>> '{}' AS at, u.full_name AS operator, trim_scale(f.litres)::text AS litres,
                 trim_scale(lag(f.litres) OVER w)::text AS "litresBefore", (f.engine_hours_at_fill - lag(f.engine_hours_at_fill) OVER w)::float8 AS hours,
                 f.filled_at AS raw_at
          FROM fuel_log f JOIN machine m ON m.id = f.machine_id JOIN app_user u ON u.id = f.filled_by
          WHERE f.job_card_id IS NOT NULL
          WINDOW w AS (PARTITION BY f.machine_id, f.job_card_id ORDER BY f.filled_at, f.id)
        ) pair WHERE raw_at > now() - make_interval(days => ${LOOK_BACK_DAYS}) AND hours < ${CLOSE_HOURS} ORDER BY raw_at DESC LIMIT 10`,
  );
  return { machines, close, fills: RECENT, percent: Math.round((ABOVE - 1) * 100), days: LOOK_BACK_DAYS };
}
