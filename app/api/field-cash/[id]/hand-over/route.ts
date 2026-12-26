import { api, readId } from "@/server/api";
import { handOverCash } from "@/server/billing/field-cash";
import { withTransaction } from "@/server/db";
import { OFFICE } from "@/shared/roles";

export const POST = api<RouteContext<"/api/field-cash/[id]/hand-over">>(OFFICE, async ({ user, context }) => {
  const id = await readId(context.params);
  return withTransaction((tx) => handOverCash(tx, id, user));
});
