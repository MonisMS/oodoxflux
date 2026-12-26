import { requirePage } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { listGroupOptions, listVillages } from "@/server/farmers";
import { listRequests, listServiceOptions } from "@/server/requests";
import { canListen } from "@/server/requests/listen";
import { OFFICE } from "@/shared/roles";
import { REQUEST_STATUSES } from "@/shared/schemas/requests";
import { RequestsScreen } from "./RequestsScreen";

export default async function RequestsPage({ searchParams }: PageProps<"/office/requests">) {
  await requirePage(OFFICE);
  const { show } = await searchParams;
  const status = REQUEST_STATUSES.find((each) => each === show) ?? "new";
  const db = getDb();
  const [items, services, villages, groups] = await Promise.all([
    listRequests(db, { status }),
    listServiceOptions(db),
    listVillages(db),
    listGroupOptions(db),
  ]);
  return (
    <RequestsScreen
      initialItems={items}
      initialStatus={status}
      services={services}
      villages={villages}
      groups={groups}
      listens={canListen()}
    />
  );
}
