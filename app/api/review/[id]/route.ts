import { api, readId } from "@/server/api";
import { getDb } from "@/server/db";
import { reviewJob } from "@/server/jobs/review";
import { OFFICE } from "@/shared/roles";

export const GET = api<RouteContext<"/api/review/[id]">>(OFFICE, async ({ user, context }) => reviewJob(getDb(), await readId(context.params), user));
