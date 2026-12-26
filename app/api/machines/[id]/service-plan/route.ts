import { api, readBody, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { cancelServicePlan, planService } from "@/server/machines";
import { OFFICE } from "@/shared/roles";
import { planServiceSchema } from "@/shared/schemas/machines";

type Context = { params: Promise<{ id: string }> };

export const POST = api<Context>(OFFICE, async ({ request, user, context }) => {
  const id = await readId(context.params);
  const input = await readBody(request, planServiceSchema);
  await withTransaction((tx) => planService(tx, id, input, user));
});

export const DELETE = api<Context>(OFFICE, async ({ user, context }) => {
  const id = await readId(context.params);
  await withTransaction((tx) => cancelServicePlan(tx, id, user));
});
