import { ComingSoon } from "@/components/ComingSoon";
import { requirePage } from "@/server/auth/session";
import { OFFICE } from "@/shared/roles";

export default async function ReviewPage() {
  await requirePage(OFFICE);
  return <ComingSoon title="menu.review" builder="Ujjwal" />;
}
