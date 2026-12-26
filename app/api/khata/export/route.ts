import { getLanguage } from "@/lib/language";
import en from "@/locales/en.json";
import hi from "@/locales/hi.json";
import { api } from "@/server/api";
import { farmersWhoOwe } from "@/server/billing";
import { csvResponse } from "@/server/csv";
import { getDb } from "@/server/db";
import { indiaDay } from "@/shared/dates";
import { OFFICE } from "@/shared/roles";

/** Every farmer who owes money, the largest first. */
export const GET = api(OFFICE, async () => {
  const hindi = (await getLanguage()) === "hi";
  const text = hindi ? hi.excel : en.excel;
  const farmers = await farmersWhoOwe(getDb());
  return csvResponse(`dharti-dues-${indiaDay(new Date())}`, [
    [text.farmer, text.phone, text.village, text.billed, text.paid, text.due, text.overdue, text.promised],
    ...farmers.map((f) => [f.name, f.phone, (hindi && f.villageNameHi) || f.villageName, Number(f.billed), Number(f.paid), Number(f.due), f.overdueSince, f.promisedOn]),
  ]);
});
