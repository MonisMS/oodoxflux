import { ComingSoon } from "@/components/ComingSoon";
import { requirePage } from "@/server/auth/session";

export default async function MyBookingsPage() {
  await requirePage(["farmer"]);
  return <ComingSoon title="menu.myBookings" builder="Ansh" />;
}
