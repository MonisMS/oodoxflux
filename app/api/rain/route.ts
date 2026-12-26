import { api, readBody, readQuery } from "@/server/api";
import { getDb, withTransaction } from "@/server/db";
import { rainTotal } from "@/server/rain";
import { listRecentRainfall, listVillageRain, recordRainfall } from "@/server/rain/queries";
import { indiaDay } from "@/shared/dates";
import { OFFICE } from "@/shared/roles";
import { rainDayQuerySchema, rainEntrySchema } from "@/shared/schemas/rain";

export const GET = api(OFFICE, async ({ request }) => {
  const query = readQuery(request, rainDayQuerySchema);
  const day = query.day ?? indiaDay(new Date());
  const db = getDb();
  const [villages, recent] = await Promise.all([listVillageRain(db, day), listRecentRainfall(db)]);
  return { day, villages, recent };
});

export const POST = api(OFFICE, async ({ request, user }) => {
  const input = await readBody(request, rainEntrySchema);
  const { updated } = await withTransaction((tx) => recordRainfall(tx, input, user));
  const db = getDb();
  const today = indiaDay(new Date());
  const [totalMm, villages, recent] = await Promise.all([
    rainTotal(db, input.villageId, today),
    listVillageRain(db, today),
    listRecentRainfall(db),
  ]);
  return { updated, totalMm, villages, recent };
});
