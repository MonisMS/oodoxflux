import { z } from "zod";
import { idSchema, parseStrictNumber } from "./bookings";

export const rainEntrySchema = z.object({
  villageId: idSchema,
  rainedOn: z.iso.date({ error: "Choose the date" }),
  mm: z.preprocess(
    parseStrictNumber,
    z
      .number({ error: "Enter the rainfall in mm" })
      .min(0, { error: "Rainfall cannot be negative" })
      .max(1000, { error: "Enter 1000 mm or less" }),
  ),
});

export const rainDayQuerySchema = z.object({
  day: z.iso.date({ error: "Enter a valid date" }).optional(),
});

export type RainEntryInput = z.infer<typeof rainEntrySchema>;

export interface VillageRainSummary {
  latitude: number;
  longitude: number;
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
