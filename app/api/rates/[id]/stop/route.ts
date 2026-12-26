import { api, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { stopGroupPrice } from "@/server/rates";

export const POST = api<{ params: Promise<{ id: string }> }>(["owner"], async ({ user, context }) => {
  const id = await readId(context.params);
  await withTransaction((tx) => stopGroupPrice(tx, id, user));
});
