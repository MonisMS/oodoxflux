import { api, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { machineRepaired } from "@/server/scheduling/stop-job";
import { OFFICE } from "@/shared/roles";

export const POST = api<RouteContext<"/api/machines/[id]/repaired">>(OFFICE, async ({ user, context }) => {
  const id = await readId(context.params);
  return withTransaction((tx) => machineRepaired(tx, id, user));
});
