import { z } from "zod";
import { idSchema } from "./bookings";
import type { QueueRow } from "./board";

/** Farmers staff left out of this plan. They keep their place. */
const skip = z.array(idSchema).max(500).default([]);
export const planPreviewSchema = z.object({ skip });
export const planApplySchema = z.object({
  skip,
  /** When the preview was made. The same plan is worked out again from this moment. */
  madeAt: z.iso.datetime({ offset: true }),
  /** What staff saw. If the plan would now be different, nothing is saved. */
  jobs: z.array(z.object({ bookingId: idSchema, startsAt: z.iso.datetime({ offset: true }), machineIds: z.array(idSchema).max(5), operatorId: idSchema.nullable() })).min(1).max(500),
});
export type PlanApply = z.infer<typeof planApplySchema>;

/** Why a farmer gets no time. The screens translate these. */
export type NoTime = "RAIN" | "LATER" | "NO_SLOT" | "SKIPPED";
export type PlanRow = Pick<QueueRow, "bookingId" | "serviceName" | "serviceNameHi" | "position" | "farmerName" | "farmerPhone" | "villageName" | "villageNameHi" | "preferredDate"> & {
  hours: number;
  /** Set when the work is longer than one day may be, so staff must book the rest too. */
  fullHours: number | null;
  job: { startsAt: string; machineIds: number[]; machines: string[]; operatorId: number | null; operator: string | null; travelMinutes: number } | null;
  why: NoTime | null;
  /** Rain so far, when the seed waits for it. */
  rainMm: number | null;
};
export type QueuePlan = { madeAt: string; rows: PlanRow[]; rainNeeded: number; daysAhead: number };

/** A machine that will already be close to the farmer. */
export type Nearby = {
  startsAt: string; code: string; machineIds: number[]; operatorId: number | null;
  /** Where it works just before. */
  villageName: string; villageNameHi: string | null;
  travelMinutes: number; fromDepotMinutes: number;
};
export const nearbySchema = z.object({
  serviceId: idSchema,
  villageId: idSchema,
  day: z.iso.date(),
  hours: z.coerce.number().min(0.5).max(12),
  crop: z.enum(["soybean", "wheat", "other"]).optional(),
});
