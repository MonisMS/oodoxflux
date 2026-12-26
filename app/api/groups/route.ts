import { api, readBody } from "@/server/api";
import { getDb, withTransaction } from "@/server/db";
import { createGroup, listGroups } from "@/server/requests/groups";
import { OFFICE } from "@/shared/roles";
import { groupCreateSchema } from "@/shared/schemas/groups";

export const GET = api(OFFICE, async () => ({ items: await listGroups(getDb()) }));

export const POST = api(OFFICE, async ({ request, user }) => {
  const input = await readBody(request, groupCreateSchema);
  const { id } = await withTransaction((tx) => createGroup(tx, input, user));
  return Response.json({ id, items: await listGroups(getDb()) }, { status: 201 });
});
