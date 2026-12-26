import { requirePage } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { listVillages } from "@/server/farmers";
import { listRequests, listServiceOptions } from "@/server/requests";
import { listFarmersForGroups, listGroups } from "@/server/requests/groups";
import { indiaDay } from "@/shared/dates";
import { OFFICE } from "@/shared/roles";
import { GroupsScreen } from "./GroupsScreen";

export default async function GroupsPage() {
  await requirePage(OFFICE);
  const db = getDb();
  const [groups, villages, farmers, services, newRequests, calledBack] = await Promise.all([
    listGroups(db),
    listVillages(db),
    listFarmersForGroups(db),
    listServiceOptions(db),
    listRequests(db, { status: "new", channel: "group", page: 1, pageSize: 100 }),
    listRequests(db, { status: "called_back", channel: "group", page: 1, pageSize: 100 }),
  ]);
  return (
    <GroupsScreen
      initialGroups={groups}
      villages={villages}
      farmers={farmers}
      services={services}
      requests={[...newRequests.items, ...calledBack.items]}
      today={indiaDay(new Date())}
    />
  );
}
