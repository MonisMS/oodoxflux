import { ComingSoon } from "@/components/ComingSoon";
import { requirePage } from "@/server/auth/session";
import { OFFICE } from "@/shared/roles";

export default async function FarmersPage() {
  await requirePage(OFFICE);
  return <ComingSoon title="menu.farmers" builder="Ansh" />;
}
