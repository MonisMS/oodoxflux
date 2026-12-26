import { z } from "zod";
import { api, readQuery } from "@/server/api";
import { getDb } from "@/server/db";
import { listVillages } from "@/server/farmers";
import { OFFICE } from "@/shared/roles";

const villagesQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
});

export const GET = api(OFFICE, async ({ request }) => {
  const { q } = readQuery(request, villagesQuerySchema);
  return { items: await listVillages(getDb(), q || undefined) };
});
