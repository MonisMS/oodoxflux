import { api, readBody, readQuery } from "@/server/api";
import { getDb, withTransaction } from "@/server/db";
import { getRequestById, listRequests, logRequest } from "@/server/requests";
import { OFFICE } from "@/shared/roles";
import { requestCreateSchema, requestListQuerySchema } from "@/shared/schemas/requests";

export const GET = api(OFFICE, async ({ request }) => {
  const query = readQuery(request, requestListQuerySchema);
  return { items: await listRequests(getDb(), query) };
});

export const POST = api(OFFICE, async ({ request, user }) => {
  const input = await readBody(request, requestCreateSchema);
  const { id, merged } = await withTransaction((tx) => logRequest(tx, input, user));
  const item = await getRequestById(getDb(), id);
  return Response.json({ request: item, merged }, { status: merged ? 200 : 201 });
});
