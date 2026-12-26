import { api, readBody, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { moveClaim } from "@/server/rates";
import { moveClaimSchema } from "@/shared/schemas/rates";

export const POST = api<{ params: Promise<{ id: string }> }>(["owner"], async ({ request, user, context }) => {
  const id = await readId(context.params);
  const input = await readBody(request, moveClaimSchema);
  await withTransaction((tx) => moveClaim(tx, id, input, user));
});
