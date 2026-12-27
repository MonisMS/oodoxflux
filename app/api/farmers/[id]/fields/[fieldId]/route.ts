import { api, readBody, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { correctFieldSize } from "@/server/farmers";
import { OFFICE } from "@/shared/roles";
import { fieldSizeSchema } from "@/shared/schemas/farmers";

/** Corrects a field size that was typed wrong. */
export const PATCH = api(OFFICE, async ({ request, user, context }) => {
  const { params } = context as { params: Promise<{ id: string; fieldId: string }> };
  const [farmerId, fieldId] = [await readId(params), await readId(params, "fieldId")];
  const input = await readBody(request, fieldSizeSchema);
  return withTransaction((tx) => correctFieldSize(tx, farmerId, fieldId, input, user));
});
