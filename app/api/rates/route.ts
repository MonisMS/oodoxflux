import { api, readBody } from "@/server/api";
import { getDb, withTransaction } from "@/server/db";
import { ratesBoard, setPrice } from "@/server/rates";
import { priceSchema } from "@/shared/schemas/rates";

export const GET = api(["owner"], () => ratesBoard(getDb()));

export const POST = api(["owner"], async ({ request, user }) => {
  const input = await readBody(request, priceSchema);
  return withTransaction((tx) => setPrice(tx, input, user));
});
