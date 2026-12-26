import { requirePage } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { listVillages } from "@/server/farmers";
import { listRecentRainfall, listVillageRain } from "@/server/rain/queries";
import { indiaDay } from "@/shared/dates";
import { OFFICE } from "@/shared/roles";
import { RainScreen } from "./RainScreen";

export default async function RainPage() {
  await requirePage(OFFICE);
  const db = getDb();
  const today = indiaDay(new Date());
  const [villages, recent, villageOptions] = await Promise.all([
    listVillageRain(db, today),
    listRecentRainfall(db),
    listVillages(db),
  ]);
  return (
    <RainScreen
      initialVillages={villages}
      initialRecent={recent}
      villageOptions={villageOptions}
      today={today}
    />
  );
}
