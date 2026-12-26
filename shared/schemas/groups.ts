import { z } from "zod";
import { BOOKED_BY_NAME_REQUIRED, bookedByNameSchema, bookedByPhoneSchema, idSchema, parseStrictNumber, requireBookedByName } from "./bookings";

export const groupCreateSchema = z.object({
  name: z
    .string({ error: "Enter the group name" })
    .trim()
    .min(2, { error: "Enter a group name" })
    .max(100, { error: "Keep the name under 100 characters" }),
  villageId: idSchema,
  leaderFarmerId: idSchema.nullable().optional(),
});

export const groupBookingRowSchema = z.object({
  farmerId: idSchema,
  fieldId: idSchema.optional(),
  crop: z.enum(["soybean", "wheat", "other"], { error: "Choose the crop" }).optional(),
  toolKind: z.enum(["battery_sprayer", "water_pump"], { error: "Choose the tool" }).optional(),
  estimatedQuantity: z.preprocess(
    parseStrictNumber,
    z.number({ error: "Enter the hours, acres or days" }).positive({ error: "Enter more than zero" }).max(500).optional(),
  ),
});

export const groupBookingSchema = z.object({
  serviceId: idSchema,
  preferredDate: z.iso.date({ error: "Choose the preferred date" }),
  requestId: idSchema.optional(),
  bookedByName: bookedByNameSchema,
  bookedByPhone: bookedByPhoneSchema,
  rows: z.array(groupBookingRowSchema).min(1, { error: "Add at least one family" }).max(40, { error: "At most 40 families at once" }),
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
