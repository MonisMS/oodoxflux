import { z } from "zod";

const choose = { error: "Choose from the list" };
export const idSchema = z.coerce.number(choose).int(choose).positive(choose);

const STRICT_NUMBER_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;

export function parseStrictNumber(value: unknown): unknown {
  if (value === undefined) return undefined;
  if (typeof value === "number") return Number.isFinite(value) ? value : Number.NaN;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed || !STRICT_NUMBER_RE.test(trimmed)) return Number.NaN;
    return Number(trimmed);
  }
  return Number.NaN;
}
const reason = z
  .string({ error: "Give a reason" })
  .trim()
  .min(5, { error: "Give a reason of at least a few words" })
  .max(300, { error: "Keep the reason under 300 characters" });
const time = (message: string) => z.iso.datetime({ offset: true, error: message });
const day = (message: string) => z.iso.date({ error: message });

export const hoursSchema = z.coerce
  .number({ error: "Enter the hours needed" })
  .min(0.5, { error: "A job needs at least half an hour" })
  .max(12, { error: "A job is at most 12 hours" })
  .multipleOf(0.5, { error: "Use steps of half an hour" });

export const slotSchema = z.object({
  /** When work starts in the field. The drive is added before it. */
  startsAt: time("Enter the start time"),
  hours: hoursSchema,
  /** Leave these out and the app picks what is nearest and free. */
  machineIds: z.array(idSchema).max(5).optional(),
  operatorId: idSchema.optional(),
});

export const bookingCreateSchema = z.object({
  farmerId: idSchema,
  serviceId: idSchema,
  /** Needed for machine jobs, not for take-home tools. */
  fieldId: idSchema.optional(),
  crop: z.enum(["soybean", "wheat", "other"], { error: "Choose the crop" }).optional(),
  /** Needed for take-home tools. */
  toolKind: z.enum(["battery_sprayer", "water_pump"], { error: "Choose the tool" }).optional(),
  preferredDate: day("Enter the date the farmer wants"),
  /** Hours, acres or days, as the service is billed. Left out for an acre service, the field's size is used. */
  estimatedQuantity: z.coerce
    .number({ error: "Enter the hours, acres or days" })
    .positive({ error: "Enter more than zero" })
    .max(500, { error: "That is too large" })
    .optional(),
  /** Leave out to join the queue. */
  slot: slotSchema.optional(),
  /** The call or message this booking answers. The farmer keeps the time they first asked. */
  requestId: idSchema.optional(),
  /** Person who called or booked on behalf of the farmer (e.g., sarpanch / group leader). */
  bookedByName: z.string().trim().max(120).optional(),
  bookedByPhone: z.string().trim().max(20).optional(),
});

export const bookingUpdateSchema = z
  .object({
    preferredDate: bookingCreateSchema.shape.preferredDate.optional(),
    crop: bookingCreateSchema.shape.crop,
    estimatedQuantity: bookingCreateSchema.shape.estimatedQuantity,
  })
  .refine((changes) => Object.values(changes).some((value) => value !== undefined), { error: "Change at least one detail" });

export const availabilitySchema = z.object({
  serviceId: idSchema,
  villageId: idSchema,
  startsAt: time("Enter the start time"),
  hours: hoursSchema,
  excludeBookingId: idSchema.optional(),
});
export const cancelSchema = z.object({ reason });
export const rescheduleSchema = z.object({ slot: slotSchema, reason: reason.optional() });
export const queueJumpSchema = z.object({
  priority: z.coerce.number().int().min(1, { error: "Choose 1 to 9" }).max(9, { error: "Choose 1 to 9" }),
  reason,
});
export const leaveSchema = z
  .object({
    from: time("Enter when the leave starts"),
    to: time("Enter when the leave ends"),
    note: z.string().trim().max(200, { error: "Keep the note under 200 characters" }).optional(),
    /** Give the operator's booked jobs to other free operators instead of refusing. */
    reassign: z.boolean().default(false),
  })
  .refine((leave) => new Date(leave.to) > new Date(leave.from), { error: "The leave must end after it starts", path: ["to"] });
export const queueQuerySchema = z.object({ serviceId: idSchema.optional() });
export const dayQuerySchema = z.object({ date: day("Enter a date") });

export type Slot = z.infer<typeof slotSchema>;
export type BookingCreate = z.infer<typeof bookingCreateSchema>;
export type BookingUpdate = z.infer<typeof bookingUpdateSchema>;
export type Leave = z.infer<typeof leaveSchema>;
