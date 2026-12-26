import { ComingSoon } from "@/components/ComingSoon";
import { requirePage } from "@/server/auth/session";

export default async function RatesPage() {
  await requirePage(["owner"]);
  return <ComingSoon title="menu.rates" builder="Neo" />;
}
