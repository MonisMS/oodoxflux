import { api, readBody } from "@/server/api";
import { addPerson, listPeople } from "@/server/auth/people";
import { getDb, withTransaction } from "@/server/db";
import { personSchema } from "@/shared/schemas/people";

export const GET = api(["owner"], async ({ user }) => listPeople(getDb(), user.id));

export const POST = api(["owner"], async ({ request, user }) => {
  const input = await readBody(request, personSchema);
  return withTransaction((tx) => addPerson(tx, input, user));
});
