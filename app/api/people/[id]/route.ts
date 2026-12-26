import { api, readBody, readId } from "@/server/api";
import { changePerson } from "@/server/auth/people";
import { withTransaction } from "@/server/db";
import { personChangeSchema } from "@/shared/schemas/people";

export const POST = api<RouteContext<"/api/people/[id]">>(["owner"], async ({ request, user, context }) => {
  const id = await readId(context.params);
  const input = await readBody(request, personChangeSchema);
  await withTransaction((tx) => changePerson(tx, id, input, user));
});
