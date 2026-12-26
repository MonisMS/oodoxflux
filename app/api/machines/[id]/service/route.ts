import { api, readBody, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { serviceDone } from "@/server/machines";
import { OFFICE } from "@/shared/roles";
import { serviceDoneSchema } from "@/shared/schemas/machines";

export const POST = api<{ params: Promise<{ id: string }> }>(OFFICE, async ({ request, user, context }) => {
  const id = await readId(context.params);
  const input = await readBody(request, serviceDoneSchema);
  await withTransaction((tx) => serviceDone(tx, id, input, user));
});
