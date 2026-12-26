import { ComingSoon } from "@/components/ComingSoon";
import { requirePage } from "@/server/auth/session";

export default async function MyJobsPage() {
  await requirePage(["operator"]);
  return <ComingSoon title="menu.myJobs" builder="Ujjwal" />;
}
