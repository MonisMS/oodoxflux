import { z } from "zod";
import type { Spoken } from "../spoken";
import { BOOKED_BY_NAME_REQUIRED, bookingFields, bookingCreateSchema, requireBookedByName, idSchema, slotSchema } from "./bookings";
import { farmerCreateSchema, fieldCreateSchema } from "./farmers";
import { requestCreateSchema } from "./requests";

/** The server also checks it against the machines we own. */
const machineCount = z.coerce.number({ error: "fieldErrors.fleet" }).int({ error: "fieldErrors.fleet" }).min(1, { error: "fieldErrors.fleet" }).max(50, { error: "fieldErrors.fleet" });

export const suggestSchema = z.object({
  serviceId: idSchema,
  villageId: idSchema,
  crop: bookingCreateSchema.shape.crop,
  /** Hours or acres, as the service is billed. */
  quantity: z.coerce.number({ error: "Enter the hours or acres" }).positive({ error: "Enter more than zero" }).max(500, { error: "That is too large" }),
  /** Machines working side by side. They share the hours or acres. */
  machines: machineCount.optional(),
  preferredDate: bookingCreateSchema.shape.preferredDate,
  /** Look only from this time on: for "show a later time". */
  after: z.iso.datetime({ offset: true }).optional(),
});
export type Suggest = z.infer<typeof suggestSchema>;

/** One machine, with what it needs and who drives it. */
export interface Crew { machineIds: number[]; machines: string[]; operatorId: number | null; operator: string | null }

export interface Suggestion {
  hours: number;
  job: { startsAt: string; machineIds: number[]; machines: string[]; operatorId: number | null; operator: string | null; travelMinutes: number;
    /** One for each machine asked for. The first is the one above. */
    crews: Crew[] } | null;
  why: "RAIN" | "NO_SLOT" | null;
  rainMm: number | null;
  rainNeeded: number;
}

/**
 * The calendar on the booking form: which days of `month` still have a free time, and every time on `day`.
 * The work, village and amount may be missing, because the calendar shows before the form is filled in.
 */
export const timesSchema = z
  .object({
    ...suggestSchema.pick({ serviceId: true, villageId: true, crop: true, quantity: true, machines: true }).partial().shape,
    day: bookingCreateSchema.shape.preferredDate,
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, { error: "Choose the month" }),
  })
  .refine((input) => [input.day, `${input.month}-01`].every((day) => Date.parse(day) < Date.now() + 400 * 86_400_000), { error: "Choose a nearer date", path: ["day"] });
export type TimesQuery = z.infer<typeof timesSchema>;

export interface Times {
  hours: number;
  /** Something about the job is not known yet: a time is free for some machine, for a short job. */
  rough: boolean;
  /** Set when no day can work yet, because the seed waits for rain. */
  why: "RAIN" | null;
  rainMm: number | null;
  rainNeeded: number;
  /** Free times on each day that is still to come. 0 means the day is full. */
  days: Record<string, number>;
  /** Every start on the day asked for, earliest first. No job means it is taken. */
  slots: { startsAt: string; job: Suggestion["job"] }[];
  /** The first free time after that day, within two weeks. */
  next: string | null;
}

export const priceSchema = z.object({ serviceId: idSchema, farmerId: idSchema.optional(), day: bookingCreateSchema.shape.preferredDate });

/** How a farmer can reach staff who are filling in the form at that moment. */
export const DESK_CHANNELS = ["call", "whatsapp_voice", "walk_in"] as const;

/** Everything staff fill in for one booking. A new farmer and a new field are saved in the same step. */
export const deskBookingSchema = bookingFields
  .omit({ farmerId: true })
  .extend({
    farmerId: idSchema.optional(),
    newFarmer: farmerCreateSchema.pick({ fullName: true, phone: true, villageId: true }).optional(),
    newField: fieldCreateSchema.optional(),
    /** Each machine gets a booking of its own, and they share the hours or acres. Every tool is out for all the days. */
    machines: machineCount.default(1),
    /** The machines and operator shown to staff for each booking. Left out, the nearest free ones are taken. */
    crews: z.array(slotSchema.pick({ machineIds: true, operatorId: true })).max(50).optional(),
    channel: z.enum(DESK_CHANNELS).default("call"),
    /** Seconds since the call began, so the farmer keeps that place and the wait is measured from it. A wrong clock does no harm. */
    startedAgo: z.coerce.number().int().min(0).default(0).transform((seconds) => Math.min(seconds, 4 * 3_600)),
    /** For whoever does the job. */
    note: requestCreateSchema.shape.note,
    /** What the farmer said, as heard. It is kept with the request. */
    said: z.string().trim().transform((words) => words.slice(0, 500)).optional(),
  })
  .refine((input) => (input.farmerId === undefined) !== (input.newFarmer === undefined), { error: "Choose the farmer", path: ["farmerId"] })
  .refine((input) => input.fieldId === undefined || input.newField === undefined, { error: "Choose one field", path: ["fieldId"] })
  .refine((input) => !input.crews || (input.slot !== undefined && input.crews.length === input.machines), {
    error: "fieldErrors.crews", path: ["crews"],
  })
  .refine(requireBookedByName, BOOKED_BY_NAME_REQUIRED);
export type DeskBooking = z.infer<typeof deskBookingSchema>;

export interface DeskResult {
  id: number;
  /** Every booking that was made: one for each machine. */
  ids: number[];
  status: "queued" | "scheduled";
  queuePosition: number | null;
  /** The farmer's own page. */
  farmerPage: string;
  /** From when the farmer asked to now. */
  waitedSeconds: number;
}

/** What was said, and the parts of the form it answers. Anything unclear is left out. */
export type Listened = Spoken & { heard: string; fullName?: string };
