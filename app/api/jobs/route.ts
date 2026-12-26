import { api, readQuery } from "@/server/api";
import { getDb } from "@/server/db";
import { listJobs, listNextJobs } from "@/server/jobs";
import { jobListSchema } from "@/shared/schemas/jobs";

export const GET = api(["operator"], async ({ request, user }) => {
  const { date } = readQuery(request, jobListSchema);
  const [jobs, next] = await Promise.all([listJobs(getDb(), user.id, date), listNextJobs(getDb(), user.id, date)]);
  return { jobs, next };
});
