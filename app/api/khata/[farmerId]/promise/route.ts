import { api, readBody, readId } from "@/server/api";
import { savePromise } from "@/server/billing/promise";
import { withTransaction } from "@/server/db";
import { OFFICE } from "@/shared/roles";
import { promiseSchema } from "@/shared/schemas/billing";

/** The day a farmer said they will pay. Send null to take it back. */
export const POST = api<RouteContext<"/api/khata/[farmerId]/promise">>(OFFICE, async ({ request, user, context }) => {
  const id = await readId(context.params, "farmerId");
  const input = await readBody(request, promiseSchema);
  await withTransaction((tx) => savePromise(tx, id, input, user));
});
