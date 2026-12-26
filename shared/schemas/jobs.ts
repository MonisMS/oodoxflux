import { z } from "zod";
import { idSchema } from "./bookings";

/** What the operator enters when a machine breaks down in the middle of a field. */
export const stopJobSchema = z.object({
  /** The machine that broke: the tractor or what it pulls. */
  machineId: idSchema,
  meterEnd: z.coerce.number({ error: "Enter the meter reading" }).min(0, { error: "Enter the meter reading" }).max(99_999_999, { error: "That is too large" }).multipleOf(0.1, { error: "Use one decimal" }),
  /** 0 when no work was done. */
  acresDone: z.coerce.number({ error: "Enter the acres done" }).min(0, { error: "Enter the acres done" }).max(500, { error: "That is too large" }).multipleOf(0.01, { error: "Use two decimals" }),
  note: z.string({ error: "Say what went wrong" }).trim().min(3, { error: "Say what went wrong" }).max(300, { error: "Keep it under 300 characters" }),
});
export type StopJob = z.infer<typeof stopJobSchema>;

export interface StopJobResult {
  acresDone: number;
  acresLeft: number;
  /** The linked booking for the rest of the field. */
  nextBookingId: number;
  /** Null while it waits in the queue. */
  next: { startsAt: string; machines: string[]; operator: string | null } | null;
}
