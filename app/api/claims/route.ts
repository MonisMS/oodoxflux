import { api, readBody } from "@/server/api";
import { withTransaction } from "@/server/db";
import { addClaim } from "@/server/rates";
import { claimSchema } from "@/shared/schemas/rates";

export const POST = api(["owner"], async ({ request, user }) => {
  const input = await readBody(request, claimSchema);
  return withTransaction((tx) => addClaim(tx, input, user));
});
