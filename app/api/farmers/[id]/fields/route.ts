import { api, readBody, readId } from "@/server/api";
import { getDb, withTransaction } from "@/server/db";
import { AppError } from "@/server/errors";
import { addField, listFields } from "@/server/farmers";
import { rows, sql } from "@/server/db";
import { OFFICE } from "@/shared/roles";
import { fieldCreateSchema } from "@/shared/schemas/farmers";

export const GET = api(OFFICE, async ({ context }) => {
  const id = await readId((context as { params: Promise<{ id: string }> }).params);
  const [exists] = await rows<{ id: number }>(getDb(), sql`SELECT id FROM farmer WHERE id = ${id}`);
  if (!exists) throw new AppError(404, "NOT_FOUND", "Farmer not found.");
  return { items: await listFields(getDb(), id) };
});

export const POST = api(OFFICE, async ({ request, user, context }) => {
  const id = await readId((context as { params: Promise<{ id: string }> }).params);
  const input = await readBody(request, fieldCreateSchema);
  return Response.json(await withTransaction((tx) => addField(tx, id, input, user)), { status: 201 });
});
