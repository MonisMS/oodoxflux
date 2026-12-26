import { api, readQuery } from "@/server/api";
import { getDb } from "@/server/db";
import { listJobs } from "@/server/jobs";
import { jobListSchema } from "@/shared/schemas/jobs";

export const GET = api(["operator"], async ({ request, user }) => ({
  jobs: await listJobs(getDb(), user.id, readQuery(request, jobListSchema).date),
}));
