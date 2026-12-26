import { ComingSoon } from "@/components/ComingSoon";
import { requirePage } from "@/server/auth/session";
import { OFFICE } from "@/shared/roles";

export default async function MessagesPage() {
  await requirePage(OFFICE);
  return <ComingSoon title="menu.messages" builder="Neo" />;
}
