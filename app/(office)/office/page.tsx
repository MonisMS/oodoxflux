import { requirePage } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { officeToday } from "@/server/office/today";
import { OFFICE } from "@/shared/roles";
import { TodayScreen } from "./TodayScreen";

export default async function OfficeHome() {
  await requirePage(OFFICE);
  return <TodayScreen first={await officeToday(getDb())} />;
}
