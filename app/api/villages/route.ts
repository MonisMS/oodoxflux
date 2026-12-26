import { api } from "@/server/api";
import { getDb } from "@/server/db";
import { listVillages } from "@/server/farmers";
import { OFFICE } from "@/shared/roles";

export const GET = api(OFFICE, async ({ request }) => {
  const q = new URL(request.url).searchParams.get("q")?.trim() || undefined;
  return { items: await listVillages(getDb(), q) };
});
