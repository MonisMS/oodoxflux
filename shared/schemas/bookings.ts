import { z } from "zod";

export const PHONE_PATTERN = /^[6-9]\d{9}$/;

const blankToUndefined = (value: unknown) => (typeof value === "string" ? value.trim() || undefined : value);
/** Who called for the farmer, such as the sarpanch. A phone number needs a name with it. */
export const bookedByNameSchema = z.preprocess(blankToUndefined, z.string().max(120, { error: "fieldErrors.nameLong" }).optional());
export const bookedByPhoneSchema = z.preprocess(blankToUndefined, z.string().regex(PHONE_PATTERN, { error: "fieldErrors.phone" }).optional());
export const requireBookedByName = (value: { bookedByName?: string | undefined; bookedByPhone?: string | undefined }) => !value.bookedByPhone || Boolean(value.bookedByName);
export const BOOKED_BY_NAME_REQUIRED = { error: "fieldErrors.callerName", path: ["bookedByName"] };

const choose = { error: "fieldErrors.choose" };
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
  .string({ error: "fieldErrors.reason" })
  .trim()
  .min(5, { error: "fieldErrors.reason" })
  .max(300, { error: "fieldErrors.noteLong" });
const time = (message: string) => z.iso.datetime({ offset: true, error: message });
const day = (message: string) => z.iso.date({ error: message });

export const hoursSchema = z.coerce
  .number({ error: "fieldErrors.hours" })
  .min(0.5, { error: "fieldErrors.hours" })
  .max(12, { error: "fieldErrors.hours" })
  .multipleOf(0.5, { error: "fieldErrors.hours" });

export const slotSchema = z.object({
  /** When work starts in the field. The drive is added before it. */
  startsAt: time("fieldErrors.time"),
  hours: hoursSchema,
  /** Leave these out and the app picks what is nearest and free. */
  machineIds: z.array(idSchema).max(5).optional(),
  operatorId: idSchema.optional(),
});

/** Without the rule between two fields, so that a form with more fields can be made from it. */
export const bookingFields = z.object({
  farmerId: idSchema,
  serviceId: idSchema,
  /** Needed for machine jobs, not for take-home tools. */
  fieldId: idSchema.optional(),
  crop: z.enum(["soybean", "wheat", "other"], { error: "fieldErrors.crop" }).optional(),
  /** Needed for take-home tools. */
  toolKind: z.enum(["battery_sprayer", "water_pump"], { error: "fieldErrors.tool" }).optional(),
  preferredDate: day("fieldErrors.date"),
  /** Hours, acres or days, as the service is billed. Left out for an acre service, the field's size is used. */
  estimatedQuantity: z.coerce
    .number({ error: "fieldErrors.quantity" })
    .positive({ error: "fieldErrors.moreThanZero" })
    .max(500, { error: "fieldErrors.tooLarge" })
    .optional(),
  /** Leave out to join the queue. */
  slot: slotSchema.optional(),
  /** The call or message this booking answers. The farmer keeps the time they first asked. */
  requestId: idSchema.optional(),
  /** Person who called or booked on behalf of the farmer (e.g., sarpanch / group leader). */
  bookedByName: bookedByNameSchema,
  bookedByPhone: bookedByPhoneSchema,
});
export const bookingCreateSchema = bookingFields.refine(requireBookedByName, BOOKED_BY_NAME_REQUIRED);

export const bookingUpdateSchema = z
  .object({
    preferredDate: bookingCreateSchema.shape.preferredDate.optional(),
    crop: bookingCreateSchema.shape.crop,
    estimatedQuantity: bookingCreateSchema.shape.estimatedQuantity,
  })
  .refine((changes) => Object.values(changes).some((value) => value !== undefined), { error: "fieldErrors.noChange" });

export const availabilitySchema = z.object({
  serviceId: idSchema,
  villageId: idSchema,
  startsAt: time("fieldErrors.time"),
  hours: hoursSchema,
  excludeBookingId: idSchema.optional(),
});
export const cancelSchema = z.object({ reason });
export const rescheduleSchema = z.object({ slot: slotSchema, reason: reason.optional() });
export const queueJumpSchema = z.object({
  priority: z.coerce.number().int().min(1, { error: "fieldErrors.priority" }).max(9, { error: "fieldErrors.priority" }),
  reason,
});
export const leaveSchema = z
  .object({
    from: time("fieldErrors.time"),
    to: time("fieldErrors.time"),
    note: z.string().trim().max(200, { error: "fieldErrors.noteLong" }).optional(),
    /** Give the operator's booked jobs to other free operators instead of refusing. */
    reassign: z.boolean().default(false),
  })
  .refine((leave) => new Date(leave.to) > new Date(leave.from), { error: "fieldErrors.leaveEnd", path: ["to"] });
export const queueQuerySchema = z.object({ serviceId: idSchema.optional() });
export const dayQuerySchema = z.object({ date: day("fieldErrors.date") });

export type Slot = z.infer<typeof slotSchema>;
export type BookingCreate = z.infer<typeof bookingCreateSchema>;
export type BookingUpdate = z.infer<typeof bookingUpdateSchema>;
export type Leave = z.infer<typeof leaveSchema>;
