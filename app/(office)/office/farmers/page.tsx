import { requirePage } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { listFarmers, listGroupOptions, listVillages } from "@/server/farmers";
import { OFFICE } from "@/shared/roles";
import { FARMERS_PER_PAGE, farmerListQuerySchema } from "@/shared/schemas/farmers";
import { FarmersScreen } from "./FarmersScreen";

export default async function FarmersPage({ searchParams }: PageProps<"/office/farmers">) {
  await requirePage(OFFICE);
  const db = getDb();
  // The search is in the address, so coming back from a farmer opens the same list.
  const asked = farmerListQuerySchema.safeParse(await searchParams);
  const query = { ...(asked.success ? asked.data : { sort: "newest" as const, page: 1 }), pageSize: FARMERS_PER_PAGE };
  const [list, villages, groups] = await Promise.all([
    listFarmers(db, query),
    listVillages(db),
    listGroupOptions(db),
  ]);
  return (
    <FarmersScreen
      initialQuery={query}
      initialItems={list.items}
      initialTotal={list.total}
      villages={villages}
      groups={groups}
    />
  );
}
