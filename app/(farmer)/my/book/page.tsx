import { ComingSoon } from "@/components/ComingSoon";
import { requirePage } from "@/server/auth/session";

export default async function BookPage() {
  await requirePage(["farmer"]);
  return <ComingSoon title="menu.book" builder="Ansh" />;
}
