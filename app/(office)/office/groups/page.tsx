import { requirePage } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { listVillages } from "@/server/farmers";
import { listServiceOptions } from "@/server/requests";
import { listFarmersForGroups, listGroups } from "@/server/requests/groups";
import { indiaDay } from "@/shared/dates";
import { OFFICE } from "@/shared/roles";
import { GroupsScreen } from "./GroupsScreen";

export default async function GroupsPage({
  searchParams,
}: {
  searchParams: Promise<{ groupId?: string; requestId?: string }>;
}) {
  await requirePage(OFFICE);
  const query = await searchParams;
  const db = getDb();
  const [groups, villages, farmers, services] = await Promise.all([
    listGroups(db),
    listVillages(db),
    listFarmersForGroups(db),
    listServiceOptions(db),
  ]);
  const initialGroupId = Number(query.groupId);
  const initialRequestId = Number(query.requestId);
  return (
    <GroupsScreen
      initialGroups={groups}
      villages={villages}
      farmers={farmers}
      services={services}
      today={indiaDay(new Date())}
      initialGroupId={Number.isSafeInteger(initialGroupId) && initialGroupId > 0 ? initialGroupId : undefined}
      initialRequestId={Number.isSafeInteger(initialRequestId) && initialRequestId > 0 ? initialRequestId : undefined}
    />
  );
}
