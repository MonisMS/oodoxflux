import { api, readBody, readId } from "@/server/api";
import { cancelPayment } from "@/server/billing";
import { withTransaction } from "@/server/db";
import { OFFICE } from "@/shared/roles";
import { voidSchema } from "@/shared/schemas/billing";

export const POST = api<RouteContext<"/api/payments/[id]/cancel">>(OFFICE, async ({ request, user, context }) => {
  const id = await readId(context.params);
  const { reason } = await readBody(request, voidSchema);
  return withTransaction((tx) => cancelPayment(tx, id, reason, user));
});
