import { requirePage } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { listVillages } from "@/server/farmers";
import { listServiceOptions } from "@/server/requests";
import { listFarmersForGroups, listGroups } from "@/server/requests/groups";
import { indiaDay } from "@/shared/dates";
import { OFFICE } from "@/shared/roles";
import { GroupsScreen } from "./GroupsScreen";

export default async function GroupsPage() {
  await requirePage(OFFICE);
  const db = getDb();
  const [groups, villages, farmers, services] = await Promise.all([
    listGroups(db),
    listVillages(db),
    listFarmersForGroups(db),
    listServiceOptions(db),
  ]);
  return (
    <GroupsScreen
      initialGroups={groups}
      villages={villages}
      farmers={farmers}
      services={services}
      today={indiaDay(new Date())}
    />
  );
}
