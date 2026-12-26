import { requirePage } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { listVillages } from "@/server/farmers";
import { flowTypes } from "@/server/flow";
import { listServiceOptions } from "@/server/requests";
import { OFFICE } from "@/shared/roles";
import { FlowScreen } from "./FlowScreen";

export default async function FlowPage() {
  const user = await requirePage(OFFICE);
  const db = getDb();
  const [villages, services, types] = await Promise.all([listVillages(db), listServiceOptions(db), flowTypes(db)]);
  const choice = ({ id, name, nameHi }: { id: number; name: string; nameHi?: string | null }) => ({ id, name, nameHi: nameHi ?? null });
  return <FlowScreen owner={user.role === "owner"} villages={villages.map(choice)} services={services.map(choice)} types={types} />;
}
