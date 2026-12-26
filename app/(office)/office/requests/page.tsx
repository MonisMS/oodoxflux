import { requirePage } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { listGroupOptions, listVillages } from "@/server/farmers";
import { listRequests, listServiceOptions } from "@/server/requests";
import { indiaDay } from "@/shared/dates";
import { OFFICE } from "@/shared/roles";
import { RequestsScreen } from "./RequestsScreen";

export default async function RequestsPage() {
  await requirePage(OFFICE);
  const db = getDb();
  const [items, services, villages, groups] = await Promise.all([
    listRequests(db, { status: "new" }),
    listServiceOptions(db),
    listVillages(db),
    listGroupOptions(db),
  ]);
  return (
    <RequestsScreen
      initialItems={items}
      services={services}
      villages={villages}
      groups={groups}
      today={indiaDay(new Date())}
    />
  );
}
