import { z } from "zod";
import { idSchema } from "./bookings";

export const rainEntrySchema = z.object({
  villageId: idSchema,
  rainedOn: z.iso.date({ error: "Choose the date" }),
  mm: z.coerce
    .number({ error: "Enter the rainfall in mm" })
    .min(0, { error: "Rainfall cannot be negative" })
    .max(1000, { error: "Enter 1000 mm or less" }),
});

export type RainEntryInput = z.infer<typeof rainEntrySchema>;

export interface VillageRainSummary {
  villageId: number;
  villageName: string;
  villageNameHi: string | null;
  districtName: string;
  totalMm: number;
  targetMm: number;
  readyForSowing: boolean;
  lastRainedOn: string | null;
  lastMm: number | null;
}

export interface RainfallLogItem {
  villageId: number;
  villageName: string;
  villageNameHi: string | null;
  rainedOn: string;
  mm: number;
}
