import { redirect } from "next/navigation";
import { requirePage } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { runningJobs } from "@/server/scheduling/stop-job";
import { BackToJob, StopJobForm } from "./StopJobForm";

export default async function BreakdownPage({ params }: PageProps<"/op/jobs/[id]/breakdown">) {
  const user = await requirePage(["operator"]);
  const id = Number((await params).id);
  const [job] = Number.isSafeInteger(id) ? await runningJobs(getDb(), user, id) : [];
  // Not this operator's, or already finished.
  if (!job) redirect("/op");
  return (
    <div className="mx-auto grid max-w-xl gap-3 lg:mx-0">
      <BackToJob id={id} />
      <StopJobForm job={job} />
    </div>
  );
}
