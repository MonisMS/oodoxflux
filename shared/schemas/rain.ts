import { z } from "zod";
import { indiaDay } from "../dates";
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

/** "What if it rains?": staff may try a rain day from tomorrow up to this many days ahead. */
export const WHAT_IF_DAYS = 10;
export const whatIfSchema = z.object({
  villageIds: z.array(idSchema).min(1).max(200),
  rainDay: z.iso.date().refine((day) => day > indiaDay(new Date()) && day <= indiaDay(Date.now() + WHAT_IF_DAYS * 86_400_000)),
});
export type WhatIfInput = z.infer<typeof whatIfSchema>;

/** A village where farmers wait to sow soybean. */
export type SowingVillage = Pick<VillageRainSummary, "villageId" | "villageName" | "villageNameHi"> & { waiting: number };
export type WhatIfChoice = "hours" | "leave" | "drill" | "all";
export interface WhatIfResult {
  firstDay: string;
  lastDay: string;
  /** In queue order. */
  rows: {
    bookingId: number; position: number; farmerName: string; farmerPhone: string; villageName: string; villageNameHi: string | null; hours: number;
    /** Null when the farmer misses out. */
    job: { startsAt: string; machines: string[]; operator: string | null } | null;
  }[];
  /** How many get a time with each choice. Empty when everyone is served anyway. */
  choices: { choice: WhatIfChoice; served: number }[];
  best: WhatIfChoice | null;
  /** What the farmers who miss out are short of most often. */
  short: "drill" | "tractor" | "operator" | null;
  have: { drills: number; tractors: number; operators: number; onLeave: string[] };
}
