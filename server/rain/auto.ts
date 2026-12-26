import "server-only";
import { z } from "zod";
import { getDb, rows, sql, withTransaction, type Db, type Tx } from "../db";
import { AppError } from "../errors";
import { indiaDay } from "@/shared/dates";
import type { RainFetched, VillageForecast } from "@/shared/schemas/rain";

// Rain from Open-Meteo (open-meteo.com): free, no key, for non-commercial use. It is a weather model's estimate for
// the place, not a gauge in the village, so a reading typed by staff is always kept.

const DAYS_BACK = 7;
const DAYS_AHEAD = 3;
const WAIT = 10_000;
const FETCHED = "rainfall.fetched";

const placeSchema = z.object({
  daily: z.object({ time: z.array(z.iso.date()), precipitation_sum: z.array(z.number().min(0).max(1000).nullable()) })
    .refine((daily) => daily.time.length === daily.precipitation_sum.length),
});
const answerSchema = z.union([z.array(placeSchema), placeSchema.transform((place) => [place])]);

/** Each village's rain by day, from a week ago to the day after tomorrow. `keep`: seconds an earlier answer may be reused. */
async function askService(db: Db, keep: number): Promise<{ villageId: number; days: { day: string; mm: number }[] }[]> {
  const villages = await rows<{ id: number; lat: number; lon: number }>(db, sql`SELECT id, latitude::float8 AS lat, longitude::float8 AS lon FROM village ORDER BY id`);
  if (villages.length === 0) return [];
  const query = new URLSearchParams({
    latitude: villages.map((v) => v.lat).join(","), longitude: villages.map((v) => v.lon).join(","),
    daily: "precipitation_sum", past_days: String(DAYS_BACK), forecast_days: String(DAYS_AHEAD), timezone: "Asia/Kolkata",
  });
  const away = new AppError(502, "RAIN_SERVICE_DOWN", "The weather service is not answering. Try again later, or enter the rain yourself.");
  let places: z.infer<typeof answerSchema>;
  try {
    const response = await fetch(`https://api.open-meteo.com/v1/forecast?${query}`, {
      signal: AbortSignal.timeout(WAIT),
      ...(keep > 0 ? { next: { revalidate: keep } } : { cache: "no-store" as const }),
    });
    if (!response.ok) throw new Error(`Open-Meteo answered ${response.status}`);
    places = answerSchema.parse(await response.json());
  } catch (error) {
    console.error("Rain could not be fetched:", error instanceof z.ZodError ? "the answer has another shape" : error instanceof Error ? error.message : error);
    throw away;
  }
  // The answer is in the order asked. One missing would give every later village its neighbour's rain.
  if (places.length !== villages.length) throw away;
  return villages.map((village, i) => {
    const { time, precipitation_sum: rain } = places[i]!.daily;
    return { villageId: village.id, days: time.flatMap((day, n) => (rain[n] == null ? [] : [{ day, mm: Math.round(rain[n] * 10) / 10 }])) };
  });
}

/** Today and the next two days. */
export async function rainForecast(db: Db): Promise<VillageForecast[]> {
  const today = indiaDay(new Date());
  return (await askService(db, 3600)).map(({ villageId, days }) => ({ villageId, days: days.filter(({ day }) => day >= today) }));
}

/** True when the reading `r` came from the service: a run is one line in the log, saved at the same moment. */
export const isEstimate = sql`EXISTS (SELECT 1 FROM audit_log a WHERE a.action = ${FETCHED} AND a.at = r.entered_at)`;

async function save(tx: Tx, readings: { villageId: number; day: string; mm: number }[]): Promise<number> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${FETCHED}))`);
  // The table needs a person. The log says it was the service.
  const [owner] = await rows<{ id: number }>(tx, sql`SELECT id FROM app_user WHERE role = 'owner' AND is_active ORDER BY id LIMIT 1`);
  if (!owner) throw new Error("There is no active owner to save the rain under");
  const saved = await rows<{ id: number }>(
    tx,
    sql`INSERT INTO rainfall AS r (village_id, rained_on, mm, entered_by, entered_at)
        SELECT x."villageId", x.day, x.mm, ${owner.id}, now()
        FROM jsonb_to_recordset(${JSON.stringify(readings)}::jsonb) AS x("villageId" int, day date, mm numeric)
        WHERE x.mm > 0 OR EXISTS (SELECT 1 FROM rainfall old WHERE old.village_id = x."villageId" AND old.rained_on = x.day)
        ON CONFLICT (village_id, rained_on) DO UPDATE SET mm = EXCLUDED.mm, entered_at = EXCLUDED.entered_at
          WHERE r.mm <> EXCLUDED.mm AND ${isEstimate}
        RETURNING r.village_id AS id`,
  );
  await tx.execute(sql`INSERT INTO audit_log (actor_id, action, entity, details)
    VALUES (NULL, ${FETCHED}, 'rainfall', ${JSON.stringify({ source: "open-meteo.com", saved: saved.length })}::jsonb)`);
  return saved.length;
}

/** Saves the last week's rain up to yesterday. Today is not over, so it waits for tomorrow. Running it again is safe. */
export async function fetchRain(): Promise<RainFetched> {
  const today = indiaDay(new Date());
  const villages = await askService(getDb(), 0);
  const readings = villages.flatMap(({ villageId, days }) => days.filter(({ day }) => day < today).map((reading) => ({ villageId, ...reading })));
  return { saved: await withTransaction((tx) => save(tx, readings)) };
}
