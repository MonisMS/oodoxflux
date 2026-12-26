import { ComingSoon } from "@/components/ComingSoon";
import { requirePage } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { runningJobs } from "@/server/scheduling/stop-job";
import { RunningJobs } from "./RunningJobs";

export default async function MyJobsPage() {
  const user = await requirePage(["operator"]);
  return (
    <>
      <RunningJobs jobs={await runningJobs(getDb(), user)} />
      <ComingSoon title="menu.myJobs" builder="Ujjwal" />
    </>
  );
}
