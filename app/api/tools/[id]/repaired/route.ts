import { api, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { toolRepaired } from "@/server/tools";
import { OFFICE } from "@/shared/roles";

export const POST = api<{ params: Promise<{ id: string }> }>(OFFICE, async ({ user, context }) => {
  const id = await readId(context.params);
  await withTransaction((tx) => toolRepaired(tx, id, user));
});
