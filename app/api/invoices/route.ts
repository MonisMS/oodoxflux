import { api, readBody } from "@/server/api";
import { createInvoice } from "@/server/billing";
import { withTransaction } from "@/server/db";
import { OFFICE } from "@/shared/roles";
import { invoiceSchema } from "@/shared/schemas/billing";

export const POST = api(OFFICE, async ({ request, user }) => {
  const { farmerId, jobCardIds } = await readBody(request, invoiceSchema);
  return withTransaction((tx) => createInvoice(tx, farmerId, jobCardIds, user));
});
