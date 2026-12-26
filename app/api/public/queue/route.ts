import { publicApi } from "@/server/api";
import { getDb } from "@/server/db";
import { listPublicQueue } from "@/server/requests/public-queue";

// Public route: no login required. Returns NO names, phone numbers, field area or money.
export const GET = publicApi(async (request) => {
  const filter = new URL(request.url).searchParams.get("filter") ?? undefined;
  return listPublicQueue(getDb(), filter);
});
