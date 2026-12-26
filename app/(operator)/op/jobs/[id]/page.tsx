import { notFound } from "next/navigation";
import { requirePage } from "@/server/auth/session";
import { JobScreen } from "./JobScreen";

export default async function JobPage({ params }: PageProps<"/op/jobs/[id]">) {
  await requirePage(["operator"]);
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  return <JobScreen id={id} />;
}
