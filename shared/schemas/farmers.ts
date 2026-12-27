import { z } from "zod";
import { idSchema, PHONE_PATTERN } from "./bookings";

export { PHONE_PATTERN };
/** The 10 digits of an Indian mobile number, however it was pasted: +91 98765 43210, 098765 43210 or 98765-43210. */
export function mobileDigits(value: string): string {
  const digits = value.replace(/\D/g, "").replace(/^0+/, "");
  return (digits.length > 10 && digits.startsWith("91") ? digits.slice(2) : digits).slice(0, 10);
}
export const MAX_FIELD_ACRES = 500;
const MAX_ENTERED_AREA = 999_999.99;
const AREA_PATTERN = /^\d{1,6}(\.\d{1,2})?$/;

export const AREA_UNITS = ["acre", "bigha"] as const;
export const LANGUAGE_CODES = ["hi", "en"] as const;
export const FARMER_SORTS = ["name", "newest", "owes", "match"] as const;

export type AreaUnit = (typeof AREA_UNITS)[number];
export type LanguageCode = (typeof LANGUAGE_CODES)[number];

export const phoneSchema = z
  .string({ error: "fieldErrors.phone" })
  .trim()
  .regex(PHONE_PATTERN, { error: "fieldErrors.phone" });

export const farmerCreateSchema = z.object({
  fullName: z
    .string({ error: "fieldErrors.farmerName" })
    .trim()
    .min(1, { error: "fieldErrors.farmerName" })
    .max(100, { error: "fieldErrors.nameLong" }),
  phone: phoneSchema,
  villageId: idSchema,
  farmerGroupId: idSchema.nullable().optional(),
  preferredLanguage: z.enum(LANGUAGE_CODES).default("hi"),
});

/** What a farmer may change on their own page. */
export const farmerNameSchema = farmerCreateSchema.pick({ fullName: true });

export const farmerUpdateSchema = z
  .object({
    fullName: farmerCreateSchema.shape.fullName.optional(),
    phone: phoneSchema.optional(),
    villageId: idSchema.optional(),
    farmerGroupId: idSchema.nullable().optional(),
    preferredLanguage: z.enum(LANGUAGE_CODES).optional(),
  })
  .refine((changes) => Object.values(changes).some((value) => value !== undefined), {
    error: "fieldErrors.noChange",
  });

const fieldSize = {
  enteredArea: z.preprocess(
    (value) => (typeof value === "number" ? String(value) : value),
    z
      .string({ error: "fieldErrors.area" })
      .trim()
      .regex(AREA_PATTERN, { error: "fieldErrors.areaNumber" })
      .refine((area) => Number(area) > 0, { error: "fieldErrors.areaZero" })
      .refine((area) => Number(area) <= MAX_ENTERED_AREA, { error: "fieldErrors.tooLarge" }),
  ),
  enteredUnit: z.enum(AREA_UNITS, { error: "fieldErrors.unit" }),
};
const sizeOk = (field: { enteredArea: string; enteredUnit: string }) => field.enteredUnit !== "acre" || Number(field.enteredArea) <= MAX_FIELD_ACRES;
const sizeError = { error: `A field can be at most ${MAX_FIELD_ACRES} acres`, path: ["enteredArea"] };
export const fieldSizeSchema = z.object(fieldSize).refine(sizeOk, sizeError);

export const fieldCreateSchema = z
  .object({
    villageId: idSchema,
    label: z
      .string({ error: "fieldErrors.fieldName" })
      .trim()
      .min(1, { error: "fieldErrors.fieldName" })
      .max(60, { error: "fieldErrors.fieldNameLong" }),
    ...fieldSize,
  })
  .refine(sizeOk, sizeError);

export const FARMERS_PER_PAGE = 10;
export const farmerListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  villageId: idSchema.optional(),
  sort: z.enum(FARMER_SORTS).default("newest"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const farmerLookupQuerySchema = z.object({
  phone: phoneSchema,
});

export type FarmerCreateInput = z.infer<typeof farmerCreateSchema>;
export type FarmerUpdateInput = z.infer<typeof farmerUpdateSchema>;
export type FieldSizeInput = z.infer<typeof fieldSizeSchema>;
export type FieldCreateInput = z.infer<typeof fieldCreateSchema>;
export type FarmerListQuery = z.infer<typeof farmerListQuerySchema>;

export interface DistrictItem {
  id: number;
  name: string;
  acresPerBigha: string;
}

export interface VillageItem {
  id: number;
  name: string;
  nameHi: string | null;
  districtId: number;
  districtName: string;
  acresPerBigha: string;
}

export interface GroupOption {
  id: number;
  name: string;
  villageId: number;
}

export interface FarmerListItem {
  id: number;
  fullName: string;
  phone: string;
  villageId: number;
  villageName: string;
  villageNameHi: string | null;
  farmerGroupId: number | null;
  groupName: string | null;
  /** What they still have to pay. Below zero when they paid ahead. */
  due: string;
}

export interface FieldItem {
  id: number;
  villageId: number;
  villageName: string;
  villageNameHi: string | null;
  districtName: string;
  label: string;
  areaAcres: string;
  enteredArea: string;
  enteredUnit: AreaUnit;
}

export interface FarmerBookingItem {
  id: number;
  serviceName: string;
  serviceNameHi: string | null;
  status: string;
  preferredDate: string;
  fieldLabel: string | null;
  crop: string | null;
  estimatedQuantity: string;
  billingUnit: string;
  startsAt: string | null;
}

export interface FarmerToolOut {
  checkoutId: number;
  toolCode: string;
  checkedOutAt: string;
  dueBackAt: string | null;
}

export interface FarmerProfile {
  id: number;
  fullName: string;
  phone: string;
  villageId: number;
  villageName: string;
  villageNameHi: string | null;
  farmerGroupId: number | null;
  groupName: string | null;
  preferredLanguage: LanguageCode;
  createdAt: string;
  fields: FieldItem[];
  khata: {
    totalBilled: string;
    totalPaid: string;
    balanceDue: string;
    oldestDueOn: string | null;
  };
  bookings: {
    total: number;
    recent: FarmerBookingItem[];
  };
  toolsOut: FarmerToolOut[];
}

export interface FarmerLookupResult {
  farmer: {
    id: number;
    fullName: string;
    phone: string;
    villageId: number;
    villageName: string;
    villageNameHi: string | null;
    farmerGroupId: number | null;
    groupName: string | null;
    preferredLanguage: LanguageCode;
    fields: FieldItem[];
    about: FarmerAbout;
  } | null;
}

/** What staff should know before they book for this farmer. */
export interface FarmerAbout {
  due: string;
  /** The day the oldest unpaid bill was due, once it has passed. */
  overdueSince: string | null;
  /** Bookings still to be done, soonest first. No start means it waits in the list. */
  bookings: { id: number; serviceName: string; serviceNameHi: string | null; startsAt: string | null }[];
  /** What they asked for and nobody has booked yet, oldest first. */
  requests: { id: number; serviceName: string | null; serviceNameHi: string | null; note: string | null; receivedAt: string }[];
}
