import { z } from "zod";
import { jobFinishSchema, type Job } from "./jobs";

const reasonOnly = z.object({
  reason: z.string({ error: "review.errors.reason" }).trim().min(5, { error: "review.errors.reason" }).max(300, { error: "jobs.errors.tooLong" }),
});
/** Why staff agreed for the farmer, or opened an agreed job again. */
export const reviewReasonSchema = reasonOnly;
/** The record as it should be, and why. Sent unchanged when the operator was right. */
export const settleSchema = jobFinishSchema.and(reasonOnly);
export type Settle = z.infer<typeof settleSchema>;

export type ReviewState = "disputed" | "waiting" | "agreed";
export type ReviewRow = {
  /** The booking's id, as on the operator's screen. */
  id: number;
  state: ReviewState;
  farmerId: number; farmerName: string; farmerPhone: string; villageName: string; villageNameHi: string | null;
  serviceName: string; serviceNameHi: string | null; fieldLabel: string | null; machineCode: string;
  operatorName: string; operatorPhone: string; doneAt: string; about: "acres" | "stuck_time" | "other" | null; note: string | null;
  unit: "hour" | "acre"; rate: string;
  minimumCharge: string;
  /** Acres of every part of the field, against the acres booked. */
  acresDone: string; acresBooked: string | null;
  /** Every part of the field is finished. */
  complete: boolean;
  acresWarning: boolean;
  /** The live bill it is on. */
  invoiceId: number | null;
};
export type ReviewStep = {
  id: number; action: "disputed" | "settled" | "agreed" | "agreed_by_office" | "reopened"; at: string; by: string | null; reason: string | null;
  changes: { what: "acres" | "stuckMinutes" | "stuckReason" | "stuckEngineOn" | "hourMeterEnd"; from: string; to: string }[];
};
export type ReviewJob = ReviewRow & {
  job: Job;
  /** More than one when a breakdown split the field. */
  parts: { id: number; machineCode: string | null; acres: string | null; state: ReviewState | "working" }[];
  history: ReviewStep[];
};
