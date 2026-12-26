import { requirePage } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { listVillages } from "@/server/farmers";
import { listRecentRainfall, listVillageRain } from "@/server/rain/queries";
import { sowingVillages } from "@/server/scheduling/what-if";
import { indiaDay } from "@/shared/dates";
import { OFFICE } from "@/shared/roles";
import { RainScreen } from "./RainScreen";

export default async function RainPage() {
  await requirePage(OFFICE);
  const db = getDb();
  const today = indiaDay(new Date());
  const [villages, recent, villageOptions, sowing] = await Promise.all([
    listVillageRain(db, today),
    listRecentRainfall(db),
    listVillages(db),
    sowingVillages(db),
  ]);
  return (
    <RainScreen
      initialVillages={villages}
      initialRecent={recent}
      villageOptions={villageOptions}
      sowing={sowing}
      today={today}
    />
  );
}
