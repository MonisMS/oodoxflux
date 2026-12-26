import { z } from "zod";
import { bookingCreateSchema, idSchema } from "./bookings";
import { phoneSchema } from "./farmers";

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
  channel: z.enum(LOGGABLE_CHANNELS, { error: "Choose how the farmer reached us" }),
  callerPhone: phoneSchema,
  rentalServiceId: idSchema.optional(),
  farmerGroupId: idSchema.optional(),
  note: z.string().trim().max(500, { error: "Keep the note under 500 characters" }).optional(),
  /** Optional call time for missed calls (ISO string with offset). Defaults to now. */
  calledAt: z.iso.datetime({ offset: true, error: "Enter a valid date and time" }).optional(),
});

export const requestListQuerySchema = z.object({
  status: z.enum(REQUEST_STATUSES).default("new"),
  channel: z.enum(REQUEST_CHANNELS).optional(),
});

export const callBackSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(1, { error: "Enter the farmer's name" })
      .max(100, { error: "Keep the name under 100 characters" })
      .optional(),
    villageId: idSchema.optional(),
    farmerGroupId: idSchema.nullable().optional(),
  })
  .refine((input) => (input.fullName === undefined) === (input.villageId === undefined), {
    error: "Give both the name and the village, or neither",
    path: ["fullName"],
  });

export const declineRequestSchema = z.object({
  note: z.string().trim().min(3, { error: "Give a short reason" }).max(300, { error: "Keep it under 300 characters" }),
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
  note: z.string().trim().max(500, { error: "Keep the note under 500 characters" }).optional(),
});
/** One farmer's request for one machine. `machine` 1 and 2 of `machines` 2 are two requests, so each gets its own time. */
export type LinkRequest = z.infer<typeof linkRequestSchema> & { machine?: number; machines?: number };

/** ASSUMPTION: nobody needs more than 3 of the same machine on one day. */
export const MOST_MACHINES = 3;
/** Several kinds of work for one field and day, each with how many machines. One kind may also be sent on its own. */
export const linkAskSchema = z.preprocess(
  (body) => (body && typeof body === "object" && "serviceId" in body && !("works" in body) ? { ...body, works: [body] } : body),
  linkRequestSchema.omit({ serviceId: true, toolKind: true, estimatedQuantity: true }).extend({
    works: z
      .array(
        linkRequestSchema.pick({ serviceId: true, toolKind: true, estimatedQuantity: true }).extend({
          machines: z.coerce.number({ error: "Choose how many" }).int({ error: "Choose how many" }).min(1, { error: "Choose how many" }).max(MOST_MACHINES, { error: `At most ${MOST_MACHINES}` }).default(1),
        }),
      )
      .min(1, { error: "Choose what you need" })
      .max(8, { error: "That is too many at once" }),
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
  note: string | null;
  hasVoiceNote: boolean;
  receivedAt: string;
  status: RequestStatus;
  handledAt: string | null;
  fields: RequestFieldSummary[];
}
