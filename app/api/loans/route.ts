import { api, readBody } from "@/server/api";
import { withTransaction } from "@/server/db";
import { addLoan } from "@/server/rates";
import { loanSchema } from "@/shared/schemas/rates";

export const POST = api(["owner"], async ({ request, user }) => {
  const input = await readBody(request, loanSchema);
  return withTransaction((tx) => addLoan(tx, input, user));
});
