import { requirePage } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { officeToday } from "@/server/office/today";
import { listVillageRain } from "@/server/rain/queries";
import { indiaDay } from "@/shared/dates";
import { OFFICE } from "@/shared/roles";
import { Overview } from "./Overview";

export default async function OfficeHome() {
  await requirePage(OFFICE);
  const db = getDb();
  const today = indiaDay(new Date());
  const [villages, todo] = await Promise.all([
    listVillageRain(db, today),
    officeToday(db),
  ]);
  return <Overview villages={villages} today={today} todo={todo} />;
}
