import { api, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { tellAccount } from "@/server/rates/accounts";

/** The owner asks an operator for the farmers' cash. The operator then sees it on their own page. */
export const POST = api<RouteContext<"/api/accounts/[id]/ask">>(["owner"], async ({ user, context }) => {
  const id = await readId(context.params);
  await withTransaction((tx) => tellAccount(tx, id, "officeAsks", user));
});
