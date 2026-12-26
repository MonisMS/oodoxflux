import { api, readId } from "@/server/api";
import { getDb } from "@/server/db";
import { getJob } from "@/server/jobs";
import { ROLES } from "@/shared/roles";

export const GET = api<RouteContext<"/api/jobs/[id]">>(ROLES, async ({ user, context }) =>
  getJob(getDb(), await readId(context.params), user),
);
