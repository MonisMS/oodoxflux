import { api, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { endReplan } from "@/server/scheduling/replan";
import { OFFICE } from "@/shared/roles";

export const POST = api<RouteContext<"/api/replans/[id]/end">>(OFFICE, async ({ user, context }) => {
  const id = await readId(context.params);
  return withTransaction((tx) => endReplan(tx, id, user));
});
