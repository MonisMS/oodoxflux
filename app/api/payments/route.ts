import { api, readBody } from "@/server/api";
import { recordPayment } from "@/server/billing";
import { withTransaction } from "@/server/db";
import { OFFICE } from "@/shared/roles";
import { paymentSchema } from "@/shared/schemas/billing";

export const POST = api(OFFICE, async ({ request, user }) => {
  const input = await readBody(request, paymentSchema);
  return withTransaction((tx) => recordPayment(tx, input, user));
});
