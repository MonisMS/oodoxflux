import { requirePage } from "@/server/auth/session";
import { getDb, rows, sql } from "@/server/db";
import { officeToday } from "@/server/office/today";
import { listVillageRain } from "@/server/rain/queries";
import { indiaDay } from "@/shared/dates";
import { OFFICE } from "@/shared/roles";
import { Overview } from "./Overview";

export default async function OfficeHome() {
  const user = await requirePage(OFFICE);
  const db = getDb();
  const today = indiaDay(new Date());
  const [villages, [queue], todo] = await Promise.all([
    listVillageRain(db, today),
    rows<{ waiting: number }>(db, sql`SELECT count(*) AS waiting FROM booking_queue`),
    officeToday(db),
  ]);
  const ready = villages.filter((village) => village.readyForSowing).length;
  return <Overview name={user.fullName} ready={ready} villages={villages.length} today={today} waiting={queue.waiting} todo={todo} />;
}
