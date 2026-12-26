import { ComingSoon } from "@/components/ComingSoon";
import { requirePage } from "@/server/auth/session";
import { OFFICE } from "@/shared/roles";

export default async function MachinesPage() {
  await requirePage(OFFICE);
  return <ComingSoon title="menu.machines" builder="Neo" />;
}
