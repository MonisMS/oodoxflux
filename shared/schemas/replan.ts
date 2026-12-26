import { z } from "zod";
import { idSchema } from "./bookings";

const time = z.iso.datetime({ offset: true, error: "Enter the time" });
const window = { startsAt: time, endsAt: time };
const note = z.string().trim().max(300, { error: "Keep it under 300 characters" });

const causeSchema = z.discriminatedUnion("cause", [
  z.object({ cause: z.literal("rain"), villageIds: z.array(idSchema).min(1, { error: "Choose at least one village" }).max(60), note: note.optional(), ...window }),
  z.object({ cause: z.literal("breakdown"), machineId: idSchema, note: note.min(3, { error: "Say what went wrong" }), ...window }),
  z.object({ cause: z.literal("leave"), operatorId: idSchema, note: note.optional(), ...window }),
]);
const MAX_DAYS = 15;
const goodWindow = (v: { startsAt: string; endsAt: string }) => {
  const length = Date.parse(v.endsAt) - Date.parse(v.startsAt);
  return length > 0 && length <= MAX_DAYS * 86_400_000;
};
const badWindow = { error: `The end must be after the start, and within ${MAX_DAYS} days`, path: ["endsAt"] };

export const replanPreviewSchema = causeSchema.refine(goodWindow, badWindow);

export const replanApplySchema = z
  .object({
    /** One for each preview, so tapping Approve twice saves once. */
    key: z.uuid(),
    event: causeSchema.refine(goodWindow, badWindow),
    items: z
      .array(
        z.discriminatedUnion("action", [
          z.object({
            action: z.literal("move"), bookingId: idSchema, oldStartsAt: time,
            startsAt: time, machineIds: z.array(idSchema).min(1).max(5), operatorId: idSchema.nullable(),
          }),
          z.object({ action: z.literal("queue"), bookingId: idSchema, oldStartsAt: time }),
          /** Rain only: staff know this field is fine. */
          z.object({ action: z.literal("keep"), bookingId: idSchema, oldStartsAt: time }),
        ]),
      )
      .max(200),
  })
  .refine((v) => v.event.cause === "rain" || v.items.every((i) => i.action !== "keep"), {
    error: "Only rain can keep the old time", path: ["items"],
  })
  .refine((v) => new Set(v.items.map((i) => i.bookingId)).size === v.items.length, { error: "A booking is listed twice", path: ["items"] });

export const answerSchema = z.object({ answer: z.enum(["accepted", "another_time"]) });

export type ReplanEvent = z.infer<typeof replanPreviewSchema>;
export type ReplanApply = z.infer<typeof replanApplySchema>;
export type Answer = z.infer<typeof answerSchema>["answer"];

/** Why a job was not moved. The screens translate these. */
export type ReplanReason = "NO_SLOT" | "SLOT_TAKEN" | "CHANGED" | "STAFF_CHOICE" | "REPLACED";

export interface ReplanJob {
  bookingId: number;
  farmerName: string;
  farmerPhone: string;
  villageName: string;
  villageNameHi?: string | null;
  serviceName: string;
  serviceNameHi?: string | null;
  hours: number;
  old: { startsAt: string; machines: string[]; operator: string | null };
  /** Null when no free time was found. */
  new: { startsAt: string; machineIds: number[]; machines: string[]; operatorId: number | null; operator: string | null } | null;
}
export interface ReplanResult {
  id: number;
  items: { bookingId: number; result: "moved" | "queued" | "failed" | "kept"; reason: ReplanReason | null }[];
}
export interface NewTime {
  id: number;
  serviceName: string;
  serviceNameHi: string | null;
  field: string | null;
  cause: "rain" | "breakdown" | "leave";
  oldStartsAt: string;
  newStartsAt: string;
  answer: "waiting" | "accepted" | "another_time";
}
