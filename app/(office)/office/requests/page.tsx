import { requirePage } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { listGroupOptions } from "@/server/farmers";
import { listRequests, listServiceOptions } from "@/server/requests";
import { OFFICE } from "@/shared/roles";
import { REQUEST_STATUSES, REQUESTS_PER_PAGE } from "@/shared/schemas/requests";
import { RequestsScreen } from "./RequestsScreen";

export default async function RequestsPage({ searchParams }: PageProps<"/office/requests">) {
  await requirePage(OFFICE);
  const { show, find } = await searchParams;
  const status = REQUEST_STATUSES.find((each) => each === show) ?? "new";
  const search = typeof find === "string" ? find.trim().slice(0, 60) : "";
  const db = getDb();
  const [first, services, groups] = await Promise.all([
    listRequests(db, { status, search, page: 1, pageSize: REQUESTS_PER_PAGE }),
    listServiceOptions(db),
    listGroupOptions(db),
  ]);
  return (
    <RequestsScreen
      first={first}
      initialStatus={status}
      initialSearch={search}
      services={services}
      groups={groups}
    />
  );
}
