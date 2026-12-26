import { z } from "zod";
import { BOOKED_BY_NAME_REQUIRED, bookedByNameSchema, bookedByPhoneSchema, idSchema, parseStrictNumber, requireBookedByName } from "./bookings";

export const groupCreateSchema = z.object({
  name: z
    .string({ error: "fieldErrors.groupName" })
    .trim()
    .min(2, { error: "fieldErrors.groupName" })
    .max(100, { error: "fieldErrors.nameLong" }),
  villageId: idSchema,
  leaderFarmerId: idSchema.nullable().optional(),
});

export const groupBookingRowSchema = z.object({
  farmerId: idSchema,
  fieldId: idSchema.optional(),
  crop: z.enum(["soybean", "wheat", "other"], { error: "fieldErrors.crop" }).optional(),
  toolKind: z.enum(["battery_sprayer", "water_pump"], { error: "fieldErrors.tool" }).optional(),
  estimatedQuantity: z.preprocess(
    parseStrictNumber,
    z.number({ error: "fieldErrors.quantity" }).positive({ error: "fieldErrors.moreThanZero" }).max(500, { error: "fieldErrors.tooLarge" }).optional(),
  ),
});

export const groupBookingSchema = z.object({
  /** The sarpanch's request this answers. The families keep its place in the queue. */
  requestId: idSchema.optional(),
  serviceId: idSchema,
  preferredDate: z.iso.date({ error: "fieldErrors.date" }),
  /** Who asked for all of them, such as the sarpanch. */
  bookedByName: bookedByNameSchema,
  bookedByPhone: bookedByPhoneSchema,
  rows: z.array(groupBookingRowSchema).min(1, { error: "fieldErrors.oneFamily" }).max(40, { error: "fieldErrors.families40" }),
}).refine(requireBookedByName, BOOKED_BY_NAME_REQUIRED);

export type GroupCreateInput = z.infer<typeof groupCreateSchema>;
export type GroupBookingInput = z.infer<typeof groupBookingSchema>;

export interface GroupDetailItem {
  id: number;
  name: string;
  villageId: number;
  villageName: string;
  villageNameHi: string | null;
  leaderFarmerId: number | null;
  leaderName: string | null;
  leaderPhone: string | null;
  memberCount: number;
  rateCount: number;
}

export interface GroupFarmerOption {
  id: number;
  fullName: string;
  phone: string;
  villageId: number;
  villageName: string;
  farmerGroupId: number | null;
  fields: { id: number; label: string; areaAcres: string }[];
}

export interface GroupBookingResult {
  groupId: number;
  count: number;
  bookings: { rowIndex: number; farmerId: number; bookingId: number; queuePosition: number | null; rate: string }[];
}
