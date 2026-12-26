import { z } from "zod";
import { idSchema, parseStrictNumber } from "./bookings";

// Messages are keys in locales/.
const whole = (max: number, error: string, min = 0) => z.preprocess(parseStrictNumber, z.number({ error }).int({ error }).min(min, { error }).max(max, { error }));
const money = z.preprocess(parseStrictNumber, z.number({ error: "machines.errors.money" }).min(0, { error: "machines.errors.money" }).max(1_000_000, { error: "machines.errors.money" }).multipleOf(0.01, { error: "machines.errors.money" }));
const startsAt = z.iso.datetime({ offset: true, error: "machines.errors.time" });
const hours = z.preprocess(parseStrictNumber, z.number({ error: "machines.errors.hours" }).min(0.5, { error: "machines.errors.hours" }).max(72, { error: "machines.errors.hours" }));
const parts = z
  .array(z.object({ partId: idSchema, quantity: whole(1000, "machines.errors.quantity", 1) }))
  .max(20)
  .default([])
  .refine((list) => new Set(list.map((part) => part.partId)).size === list.length, { error: "machines.errors.twice" });
/** Made once for each form that is opened, so a second tap is saved only once. */
const key = z.uuid();

export const planServiceSchema = z.object({ startsAt, hours });
export const serviceDoneSchema = z.object({
  startsAt,
  hours,
  /** The engine's reading when it was serviced. */
  meter: z.preprocess(parseStrictNumber, z.number({ error: "machines.errors.meter" }).min(0, { error: "machines.errors.meter" }).max(99_999, { error: "machines.errors.meter" })),
  note: z.string().trim().max(300).optional(),
  labourCost: money.default(0),
  parts,
});
/** Everything is optional: the Re-plan screen has only a "Repaired" button. */
export const repairDoneSchema = z.preprocess((value) => value ?? {}, z.object({ note: z.string().trim().max(300).optional(), labourCost: money.default(0), parts }));
export const partSchema = z.object({
  partNo: z.string().trim().min(2, { error: "machines.errors.partNo" }).max(40, { error: "machines.errors.partNo" }).transform((text) => text.toUpperCase()),
  name: z.string().trim().min(2, { error: "machines.errors.name" }).max(80, { error: "machines.errors.name" }),
  machineTypeId: idSchema,
  reorderLevel: whole(10_000, "machines.errors.quantity"),
  unitCost: money,
});
export const buyPartSchema = z.object({ quantity: whole(10_000, "machines.errors.quantity", 1), unitCost: money, key });
export const countPartSchema = z.object({ onHand: whole(100_000, "machines.errors.quantity") });

export type PlanService = z.infer<typeof planServiceSchema>;
export type ServiceDone = z.infer<typeof serviceDoneSchema>;
export type RepairDone = z.infer<typeof repairDoneSchema>;
export type PartInput = z.infer<typeof partSchema>;
export type BuyPart = z.infer<typeof buyPartSchema>;

export type MachineRow = {
  id: number; code: string; type: string; typeId: number; status: "available" | "under_repair";
  /** Null for a machine without an engine: it is not serviced by hours. */
  meter: number | null; lastService: number | null; interval: number | null; hoursLeft: number | null; hoursBooked: number | null;
  plan: { startsAt: string; endsAt: string; canCancel: boolean } | null;
  problem: { note: string; reportedAt: string } | null;
  laterJobs: number;
};
export type PartRow = { id: number; partNo: string; name: string; type: string; typeId: number; onHand: number; reorderLevel: number; unitCost: string; low: boolean; toBuy: number; cost: string };
export type MachineBoard = { machines: MachineRow[]; parts: PartRow[]; buyTotal: string; types: { id: number; name: string }[] };
