import { api, doneAgo, readBody, readId } from "@/server/api";
import { listFieldCash, takeFieldCash } from "@/server/billing/field-cash";
import { getDb, withTransaction } from "@/server/db";
import { fieldCashSchema } from "@/shared/schemas/billing";

type Context = RouteContext<"/api/jobs/[id]/cash">;

export const GET = api<Context>(["operator"], async ({ user, context }) => listFieldCash(getDb(), await readId(context.params), user));

export const POST = api<Context>(["operator"], async ({ request, user, context }) => {
  const id = await readId(context.params);
  const input = await readBody(request, fieldCashSchema);
  return withTransaction((tx) => takeFieldCash(tx, id, input, user, doneAgo(request)));
});
