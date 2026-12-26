import { requirePage } from "@/server/auth/session";
import { getDb, rows, sql } from "@/server/db";
import { officeToday } from "@/server/office/today";
import { listVillageRain } from "@/server/rain/queries";
import { indiaDay } from "@/shared/dates";
import { OFFICE } from "@/shared/roles";
import { Overview } from "./Overview";

export default async function OfficeHome() {
  await requirePage(OFFICE);
  const db = getDb();
  const today = indiaDay(new Date());
  const [villages, [counts], todo] = await Promise.all([
    listVillageRain(db, today),
    rows<{ jobs: number; waiting: number }>(
      db,
      sql`
      SELECT (SELECT count(*) FROM booking_queue) AS waiting,
        (SELECT count(DISTINCT booking_id) FROM machine_schedule
          WHERE NOT is_cancelled AND kind = 'job'
          AND starts_at < (${today}::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata'
          AND ends_at > ${today}::date::timestamp AT TIME ZONE 'Asia/Kolkata') AS jobs`,
    ),
    officeToday(db),
  ]);
  return <Overview villages={villages} today={today} counts={counts} todo={todo} />;
}
