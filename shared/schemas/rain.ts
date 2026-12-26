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
  /** The part of the total that came from the weather service, not from staff. */
  estimatedMm: number;
}

export interface RainfallLogItem {
  villageId: number;
  villageName: string;
  villageNameHi: string | null;
  rainedOn: string;
  mm: number;
  /** From the weather service. Staff can correct it. */
  estimate: boolean;
}

export interface RainFetched {
  /** Readings added or corrected. */
  saved: number;
}
export interface VillageForecast {
  villageId: number;
  days: { day: string; mm: number }[];
}
