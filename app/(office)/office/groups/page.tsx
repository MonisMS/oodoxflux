import { ComingSoon } from "@/components/ComingSoon";
import { requirePage } from "@/server/auth/session";
import { OFFICE } from "@/shared/roles";

export default async function GroupsPage() {
  await requirePage(OFFICE);
  return <ComingSoon title="menu.groups" builder="Ansh" />;
}
