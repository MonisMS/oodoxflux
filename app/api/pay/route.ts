import { api, readBody, readQuery } from "@/server/api";
import { getDb, withTransaction } from "@/server/db";
import { payBoard, payOperator } from "@/server/rates/pay";
import { payRangeSchema, paySchema } from "@/shared/schemas/rates";

export const GET = api(["owner"], ({ request }) => payBoard(getDb(), new URL(request.url).search ? readQuery(request, payRangeSchema) : null));

export const POST = api(["owner"], async ({ request, user }) => {
  const input = await readBody(request, paySchema);
  return withTransaction((tx) => payOperator(tx, input, user));
});
