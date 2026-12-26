import { api, readBody, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { payEmi } from "@/server/rates";
import { payEmiSchema } from "@/shared/schemas/rates";

export const POST = api<{ params: Promise<{ id: string }> }>(["owner"], async ({ request, user, context }) => {
  const id = await readId(context.params);
  const { dueOn } = await readBody(request, payEmiSchema);
  await withTransaction((tx) => payEmi(tx, id, dueOn, user));
});
