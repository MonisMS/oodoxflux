import { api, readBody, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { settleAccount } from "@/server/rates/accounts";
import { settleSchema } from "@/shared/schemas/accounts";

export const POST = api<RouteContext<"/api/accounts/[id]/settle">>(["owner"], async ({ request, user, context }) => {
  const id = await readId(context.params);
  const input = await readBody(request, settleSchema);
  await withTransaction((tx) => settleAccount(tx, id, input, user));
});
