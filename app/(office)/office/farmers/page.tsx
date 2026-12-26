import { requirePage } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { listFarmers, listGroupOptions, listVillages } from "@/server/farmers";
import { OFFICE } from "@/shared/roles";
import { FARMERS_PER_PAGE } from "@/shared/schemas/farmers";
import { FarmersScreen } from "./FarmersScreen";

export default async function FarmersPage() {
  await requirePage(OFFICE);
  const db = getDb();
  const [list, villages, groups] = await Promise.all([
    listFarmers(db, { sort: "name", page: 1, pageSize: FARMERS_PER_PAGE }),
    listVillages(db),
    listGroupOptions(db),
  ]);
  return (
    <FarmersScreen
      initialItems={list.items}
      initialTotal={list.total}
      villages={villages}
      groups={groups}
    />
  );
}
