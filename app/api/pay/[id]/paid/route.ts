import { api, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { markPaid } from "@/server/rates/pay";

export const POST = api<{ params: Promise<{ id: string }> }>(["owner"], async ({ user, context }) => {
  const id = await readId(context.params);
  await withTransaction((tx) => markPaid(tx, id, user));
});
