import { ComingSoon } from "@/components/ComingSoon";
import { requirePage } from "@/server/auth/session";

export default async function FarmerHome() {
  await requirePage(["farmer"]);
  return <ComingSoon title="menu.home" builder="Ansh" />;
}
