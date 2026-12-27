import { z } from "zod";
import { bookingCreateSchema, idSchema } from "./bookings";
import { farmerCreateSchema, phoneSchema } from "./farmers";
import type { DayPart } from "../spoken";

export const REQUEST_CHANNELS = [
  "call",
  "missed_call",
  "whatsapp_voice",
  "walk_in",
  "group",
  "system_followup",
] as const;

export const LOGGABLE_CHANNELS = ["call", "missed_call", "whatsapp_voice", "walk_in", "group"] as const;
export const REQUEST_STATUSES = ["new", "called_back", "booked", "declined"] as const;

export type RequestChannel = (typeof REQUEST_CHANNELS)[number];
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const MAX_VOICE_NOTE_BYTES = 4_500_000;

export const ALLOWED_AUDIO_TYPES = [
  "audio/mpeg",
  "audio/mp3",
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/ogg",
  "audio/opus",
  "audio/wav",
  "audio/x-wav",
  "audio/webm",
  "audio/aac",
] as const;

export const requestCreateSchema = z.object({
  channel: z.enum(LOGGABLE_CHANNELS, { error: "fieldErrors.channel" }),
  callerPhone: phoneSchema,
  rentalServiceId: idSchema.optional(),
  farmerGroupId: idSchema.optional(),
  note: z.string().trim().max(500, { error: "fieldErrors.noteLong" }).optional(),
  /** Optional call time for missed calls (ISO string with offset). Defaults to now. */
  calledAt: z.iso.datetime({ offset: true, error: "fieldErrors.dateTime" }).optional(),
});

export const REQUEST_FILTERS = [...REQUEST_CHANNELS, "link"] as const;
export type RequestFilter = (typeof REQUEST_FILTERS)[number];
export const REQUESTS_PER_PAGE = 8;
export const requestListQuerySchema = z.object({
  status: z.enum(REQUEST_STATUSES).default("new"),
  /** `link`: what farmers sent from their own page. */
  channel: z.enum(REQUEST_FILTERS).optional(),
  /** A part of the name, or of the number. */
  search: z.string().trim().max(60).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(100),
});
export interface RequestPage {
  items: RequestItem[];
  total: number;
  /** How many there are of each status, with the same search and filter. */
  counts: Record<RequestStatus, number>;
  /** Lower than asked for when the last rows of that page have gone. */
  page: number;
}

export const callBackSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(1, { error: "fieldErrors.farmerName" })
      .max(100, { error: "fieldErrors.nameLong" })
      .optional(),
    villageId: idSchema.optional(),
    farmerGroupId: idSchema.nullable().optional(),
  })
  .refine((input) => (input.fullName === undefined) === (input.villageId === undefined), {
    error: "fieldErrors.nameAndVillage",
    path: ["fullName"],
  });

/** How a call to the farmer ended. "Not needed" is a decline. */
export const callOutcomeSchema = z.discriminatedUnion("outcome", [
  z.object({ outcome: z.literal("talked") }),
  z.object({ outcome: z.literal("no_answer") }),
  z.object({ outcome: z.literal("later"), at: z.iso.datetime({ offset: true, error: "fieldErrors.dateTime" }) }),
]);
export type CallOutcome = z.infer<typeof callOutcomeSchema>;
/** The line in the log that is taken back. */
export const undoRequestSchema = z.object({ logId: idSchema });

export const declineRequestSchema = z.object({
  note: z.string().trim().min(3, { error: "fieldErrors.reason" }).max(300, { error: "fieldErrors.noteLong" }),
});

/** What a farmer chooses on their own link. Staff still check it and book. No field means it is not saved with us yet. */
export const linkRequestSchema = z.object({
  serviceId: idSchema,
  fieldId: idSchema.optional(),
  crop: bookingCreateSchema.shape.crop,
  toolKind: bookingCreateSchema.shape.toolKind,
  preferredDate: bookingCreateSchema.shape.preferredDate,
  estimatedQuantity: bookingCreateSchema.shape.estimatedQuantity,
  /** Their own words: typed, or written down from what they said. */
  note: z.string().trim().max(500, { error: "fieldErrors.noteLong" }).optional(),
});
/** One farmer's request for one machine. `machine` 1 and 2 of `machines` 2 are two requests, so each gets its own time. */
export type LinkRequest = z.infer<typeof linkRequestSchema> & { machine?: number; machines?: number };

/** ASSUMPTION: nobody needs more than 3 of the same machine on one day. */
export const MOST_MACHINES = 3;
/** Several kinds of work for one field and day, each with how many machines. One kind may also be sent on its own. */
export const linkAskSchema = z.preprocess(
  (body) => (body && typeof body === "object" && "serviceId" in body && !("works" in body) ? { ...body, works: [body] } : body),
  linkRequestSchema.omit({ serviceId: true, toolKind: true, estimatedQuantity: true }).extend({
    /** The farmer may correct their name while asking. */
    fullName: farmerCreateSchema.shape.fullName.optional(),
    works: z
      .array(
        linkRequestSchema.pick({ serviceId: true, toolKind: true, estimatedQuantity: true }).extend({
          machines: z.coerce.number({ error: "fieldErrors.machines" }).int({ error: "fieldErrors.machines" }).min(1, { error: "fieldErrors.machines" }).max(MOST_MACHINES, { error: "fieldErrors.machines" }).default(1),
        }),
      )
      .min(1, { error: "fieldErrors.choose" })
      .max(8, { error: "fieldErrors.tooLarge" }),
  }),
);
export type LinkAsk = z.infer<typeof linkAskSchema>;

export type RequestCreateInput = z.infer<typeof requestCreateSchema>;
export type RequestListQuery = z.infer<typeof requestListQuerySchema>;
export type CallBackInput = z.infer<typeof callBackSchema>;
export type DeclineRequestInput = z.infer<typeof declineRequestSchema>;

export interface ServiceOption {
  id: number;
  code: string;
  name: string;
  nameHi: string;
  billingUnit: "hour" | "acre" | "day";
  isTakeHome: boolean;
  /** For work billed by the hour: how long an acre took in finished jobs. Null until there are enough of them. */
  hoursPerAcre: number | null;
  /** How many can work at the same time. Null for take-home tools. */
  mostMachines: number | null;
  /** How many tools of each kind can be lent. */
  mostTools: Record<string, number>;
}

/** What the farmer told the phone line. Whatever is missing was not clear. */
export interface PhoneAnswers {
  /** They heard it all read back and said yes. */
  confirmed: boolean;
  fullName?: string;
  serviceCode?: string;
  toolKind?: "battery_sprayer" | "water_pump";
  crop?: "soybean" | "wheat" | "other";
  villageId?: number;
  /** The village as they said it, when it is not in the list. */
  villageSaid?: string;
  day?: string;
  machines?: number;
  /** When it suits them. The office decides the hour. */
  time?: DayPart;
  quantity?: { amount: number; unit: "hour" | "acre" | "day" | "bigha" };
}

export interface RequestFieldSummary {
  id: number;
  label: string;
  villageId: number;
  villageName: string;
  villageNameHi: string | null;
  areaAcres: string;
}

export interface RequestItem {
  id: number;
  channel: RequestChannel;
  callerPhone: string;
  farmerId: number | null;
  farmerName: string | null;
  farmerVillageId: number | null;
  farmerVillageName: string | null;
  farmerVillageNameHi: string | null;
  farmerGroupId: number | null;
  groupName: string | null;
  rentalServiceId: number | null;
  serviceName: string | null;
  serviceNameHi: string | null;
  /** Set when the farmer sent it from their own link. */
  asked: LinkRequest | null;
  /** Set when the phone line took the call. */
  told: (PhoneAnswers & { villageName: string | null; villageNameHi: string | null }) | null;
  note: string | null;
  hasVoiceNote: boolean;
  receivedAt: string;
  status: RequestStatus;
  handledAt: string | null;
  waitedSeconds: number;
  /** How the last call ended, while nobody has got further than that. */
  lastCall: { outcome: "no_answer" | "later"; at: string; tries: number; due: boolean } | null;
  /** What the request became. A group's request has one for each farmer, and names the first. */
  booking: { id: number; status: "queued" | "scheduled" | "in_progress" | "completed" | "cancelled"; startsAt: string | null } | null;
  /** Why staff said no, and what the farmer had said before that. */
  declined: { reason: string; note: string | null } | null;
  fields: RequestFieldSummary[];
}
