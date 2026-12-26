import { ComingSoon } from "@/components/ComingSoon";
import { requirePage } from "@/server/auth/session";

export default async function BusinessPage() {
  await requirePage(["owner"]);
  return <ComingSoon title="menu.business" builder="Neo" />;
}
