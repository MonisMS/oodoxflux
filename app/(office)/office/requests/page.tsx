import { requirePage } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { listGroupOptions, listVillages } from "@/server/farmers";
import { listRequests, listServiceOptions } from "@/server/requests";
import { canListen } from "@/server/requests/listen";
import { OFFICE } from "@/shared/roles";
import { REQUEST_STATUSES, REQUESTS_PER_PAGE } from "@/shared/schemas/requests";
import { RequestsScreen } from "./RequestsScreen";

export default async function RequestsPage({ searchParams }: PageProps<"/office/requests">) {
  await requirePage(OFFICE);
  const { show } = await searchParams;
  const status = REQUEST_STATUSES.find((each) => each === show) ?? "new";
  const db = getDb();
  const [first, services, villages, groups] = await Promise.all([
    listRequests(db, { status, page: 1, pageSize: REQUESTS_PER_PAGE }),
    listServiceOptions(db),
    listVillages(db),
    listGroupOptions(db),
  ]);
  return (
    <RequestsScreen
      first={first}
      initialStatus={status}
      services={services}
      villages={villages}
      groups={groups}
      listens={canListen()}
    />
  );
}
