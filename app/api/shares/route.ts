import { api, readBody } from "@/server/api";
import { createShare, listShares } from "@/server/business/shares";
import { getDb, withTransaction } from "@/server/db";
import { shareSchema } from "@/shared/schemas/business";

export const GET = api(["owner"], () => listShares(getDb()));

export const POST = api(["owner"], async ({ request, user }) => {
  const { days } = await readBody(request, shareSchema);
  return withTransaction((tx) => createShare(tx, days, user));
});
