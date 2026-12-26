import { api, readBody, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { machineRepaired } from "@/server/scheduling/stop-job";
import { OFFICE } from "@/shared/roles";
import { repairDoneSchema } from "@/shared/schemas/machines";

export const POST = api<RouteContext<"/api/machines/[id]/repaired">>(OFFICE, async ({ request, user, context }) => {
  const id = await readId(context.params);
  const done = await readBody(request, repairDoneSchema);
  return withTransaction((tx) => machineRepaired(tx, id, done, user));
});
