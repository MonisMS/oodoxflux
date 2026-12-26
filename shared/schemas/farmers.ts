import { z } from "zod";
import { idSchema } from "./bookings";

export const PHONE_PATTERN = /^[6-9]\d{9}$/;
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
export const FARMER_SORTS = ["name", "newest"] as const;

export type AreaUnit = (typeof AREA_UNITS)[number];
export type LanguageCode = (typeof LANGUAGE_CODES)[number];

export const phoneSchema = z
  .string({ error: "Enter a mobile number" })
  .trim()
  .regex(PHONE_PATTERN, { error: "Enter a 10-digit mobile number starting with 6 to 9" });

export const farmerCreateSchema = z.object({
  fullName: z
    .string({ error: "Enter the farmer's name" })
    .trim()
    .min(1, { error: "Enter the farmer's name" })
    .max(100, { error: "Keep the name under 100 characters" }),
  phone: phoneSchema,
  villageId: idSchema,
  farmerGroupId: idSchema.nullable().optional(),
  preferredLanguage: z.enum(LANGUAGE_CODES).default("hi"),
});

export const farmerUpdateSchema = z
  .object({
    fullName: farmerCreateSchema.shape.fullName.optional(),
    phone: phoneSchema.optional(),
    villageId: idSchema.optional(),
    farmerGroupId: idSchema.nullable().optional(),
    preferredLanguage: z.enum(LANGUAGE_CODES).optional(),
  })
  .refine((changes) => Object.values(changes).some((value) => value !== undefined), {
    error: "Change at least one detail",
  });

export const fieldCreateSchema = z
  .object({
    villageId: idSchema,
    label: z
      .string({ error: "Give the field a name, e.g. Near the canal" })
      .trim()
      .min(1, { error: "Give the field a name, e.g. Near the canal" })
      .max(60, { error: "Keep the field name under 60 characters" }),
    enteredArea: z.preprocess(
      (value) => (typeof value === "number" ? String(value) : value),
      z
        .string({ error: "Enter the field size" })
        .trim()
        .regex(AREA_PATTERN, { error: "Enter the size as a number with up to 2 decimals" })
        .refine((area) => Number(area) > 0, { error: "The size must be more than 0" })
        .refine((area) => Number(area) <= MAX_ENTERED_AREA, { error: "The size is too large" }),
    ),
    enteredUnit: z.enum(AREA_UNITS, { error: "Choose acre or bigha" }),
  })
  .refine((field) => field.enteredUnit !== "acre" || Number(field.enteredArea) <= MAX_FIELD_ACRES, {
    error: `A field can be at most ${MAX_FIELD_ACRES} acres`,
    path: ["enteredArea"],
  });

export const farmerListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  villageId: idSchema.optional(),
  sort: z.enum(FARMER_SORTS).default("name"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const farmerLookupQuerySchema = z.object({
  phone: phoneSchema,
});

export type FarmerCreateInput = z.infer<typeof farmerCreateSchema>;
export type FarmerUpdateInput = z.infer<typeof farmerUpdateSchema>;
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
  fieldCount: number;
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
  } | null;
}
