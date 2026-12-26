import { z } from "zod";
import { idSchema, parseStrictNumber } from "./bookings";
import { PAYMENT_METHODS } from "./billing";

// Messages are keys in locales/.
const reference = z.string().transform((text) => text.replace(/\s/g, "").toUpperCase()).optional();
const upiOk = (input: { method?: string; reference?: string }) => input.method !== "upi" || /^[A-Z0-9]{6,35}$/.test(input.reference ?? "");
const upiError = { error: "khata.errors.reference", path: ["reference"] };

export const TOOL_KINDS = ["battery_sprayer", "water_pump"] as const;
export const handOutSchema = z
  .object({
    bookingId: idSchema,
    condition: z.enum(["good", "worn"]).optional(),
    toolId: z.preprocess(parseStrictNumber, z.number({ error: "tools.errors.tool" }).int().positive({ error: "tools.errors.tool" })),
    days: z.preprocess(parseStrictNumber, z.number({ error: "tools.errors.days" }).int({ error: "tools.errors.days" }).min(1, { error: "tools.errors.days" }).max(30, { error: "tools.errors.days" })),
    /** How the deposit was paid. */
    method: z.enum(PAYMENT_METHODS, { error: "khata.errors.method" }),
    reference,
  })
  .refine(upiOk, upiError);
export const takeBackSchema = z
  .object({
    condition: z.enum(["good", "worn", "damaged", "lost"], { error: "tools.errors.condition" }),
    damageCharge: z.preprocess(parseStrictNumber, z.number({ error: "tools.errors.damage" }).min(0, { error: "tools.errors.damage" }).max(50_000, { error: "tools.errors.damage" }).multipleOf(0.01, { error: "tools.errors.damage" }).default(0)),
    damageNote: z.string().trim().max(200, { error: "tools.errors.note" }).optional(),
    /** How the rest of the deposit is handed back. */
    method: z.enum(PAYMENT_METHODS, { error: "khata.errors.method" }).default("cash"),
    reference,
  })
  .refine((input) => input.damageCharge === 0 || (input.damageNote ?? "").length >= 3, { error: "tools.errors.note", path: ["damageNote"] });

export type HandOutInput = z.infer<typeof handOutSchema>;
export type TakeBackInput = z.infer<typeof takeBackSchema>;
export type ToolKind = (typeof TOOL_KINDS)[number];
type Person = { farmerId: number; farmerName: string; phone: string; villageName: string; villageNameHi: string | null };
export type ToolOut = Person & {
  conditionOut: "good" | "worn";
  id: number; code: string; kind: ToolKind; outAt: string; dueOn: string;
  /** What it costs if it comes back today. */
  rentDays: number; lateDays: number; dailyRate: string; rent: string; lateFee: string; deposit: string;
};
export type ToolWaiting = Person & { bookingId: number; kind: ToolKind; position: number; preferredDate: string; days: number; movedUp: string | null; ready: boolean };
export type StoreTool = { id: number; code: string; kind: ToolKind; condition: "good" | "worn" | "damaged" };
export type ToolBoard = {
  serviceId: number; deposit: string;
  out: ToolOut[]; waiting: ToolWaiting[]; store: StoreTool[];
  /** Came back, but their bill was cancelled or never made. */
  unbilled: { id: number; code: string; farmerId: number; farmerName: string; returnedAt: string }[];
};
export type Settlement = { rentDays: number; rent: string; lateDays: number; lateFee: string; damage: string; fromDeposit: string; refund: string; billed: string; invoiceId: number };
