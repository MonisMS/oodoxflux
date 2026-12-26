import { api } from "@/server/api";
import { stopShare } from "@/server/business/shares";
import { withTransaction } from "@/server/db";

export const DELETE = api<{ params: Promise<{ token: string }> }>(["owner"], async ({ user, context }) => {
  const { token } = await context.params;
  await withTransaction((tx) => stopShare(tx, token, user));
});
