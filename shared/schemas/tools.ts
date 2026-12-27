import { z } from "zod";
import { idSchema, parseStrictNumber } from "./bookings";
import { PAYMENT_METHODS } from "./billing";

// Messages are keys in locales/.
const reference = z.string().transform((text) => text.replace(/\s/g, "").toUpperCase()).optional();
const upiOk = (input: { method?: string; reference?: string }) => input.method !== "upi" || /^[A-Z0-9]{6,35}$/.test(input.reference ?? "");
const upiError = { error: "khata.errors.reference", path: ["reference"] };

export const TOOL_KINDS = ["battery_sprayer", "water_pump"] as const;
export const TOOL_CHECK_ITEMS = ["body", "blade_nozzle", "tank_hose", "accessories", "clean"] as const;
export type ToolCheckItem = (typeof TOOL_CHECK_ITEMS)[number];

export const toolInspectionEntrySchema = z
  .object({
    item: z.enum(TOOL_CHECK_ITEMS),
    ok: z.boolean(),
    note: z.string().trim().max(200, { error: "tools.errors.inspectionNote" }).optional(),
  })
  .refine((entry) => entry.ok || (entry.note ?? "").length > 0, {
    error: "tools.errors.inspectionNote",
    path: ["note"],
  });
export type ToolInspectionEntry = z.infer<typeof toolInspectionEntrySchema>;

const uniqueInspection = z
  .array(toolInspectionEntrySchema)
  .max(TOOL_CHECK_ITEMS.length)
  .refine((items) => new Set(items.map((entry) => entry.item)).size === items.length, {
    error: "tools.errors.inspectionNote",
  })
  .optional();

export const handOutSchema = z
  .object({
    bookingId: idSchema,
    condition: z.enum(["good", "worn"], { error: "tools.errors.condition" }),
    toolId: z.preprocess(parseStrictNumber, z.number({ error: "tools.errors.tool" }).int().positive({ error: "tools.errors.tool" })),
    days: z.preprocess(parseStrictNumber, z.number({ error: "tools.errors.days" }).int({ error: "tools.errors.days" }).min(1, { error: "tools.errors.days" }).max(30, { error: "tools.errors.days" })),
    /** How the deposit was paid. */
    method: z.enum(PAYMENT_METHODS, { error: "khata.errors.method" }),
    reference,
    inspection: uniqueInspection,
  })
  .refine(upiOk, upiError);
export const takeBackSchema = z
  .object({
    condition: z.enum(["good", "worn", "damaged", "lost"], { error: "tools.errors.condition" }),
    damageCharge: z.preprocess(parseStrictNumber, z.number({ error: "tools.errors.damage" }).min(0, { error: "tools.errors.damage" }).max(50_000, { error: "tools.errors.damage" }).multipleOf(0.01, { error: "tools.errors.damage" }).optional()),
    damageNote: z.string().trim().max(200, { error: "tools.errors.note" }).optional(),
    /** Explicit confirmation required before returning the full deposit for a lost tool. */
    confirmLostRefund: z.boolean().optional(),
    /** How the rest of the deposit is handed back. */
    method: z.enum(PAYMENT_METHODS, { error: "khata.errors.method" }).default("cash"),
    reference,
    inspection: uniqueInspection,
  })
  .superRefine((input, ctx) => {
    // Left empty it would give the whole deposit back, so nothing to pay is typed as 0.
    if ((input.condition === "damaged" || input.condition === "lost") && input.damageCharge === undefined) {
      ctx.addIssue({ code: "custom", path: ["damageCharge"], message: "tools.errors.damage" });
    }
    const needsNote = (input.damageCharge ?? 0) > 0 || input.condition === "damaged" || input.condition === "lost";
    if (needsNote && (input.damageNote ?? "").length < 3) {
      ctx.addIssue({ code: "custom", path: ["damageNote"], message: "tools.errors.note" });
    }
    if (input.condition === "lost" && input.damageCharge === 0 && !input.confirmLostRefund) {
      ctx.addIssue({ code: "custom", path: ["confirmLostRefund"], message: "tools.errors.lostConfirm" });
    }
  });

export type HandOutInput = z.infer<typeof handOutSchema>;
export type TakeBackInput = z.infer<typeof takeBackSchema>;
export type ToolKind = (typeof TOOL_KINDS)[number];
type Person = { farmerId: number; farmerName: string; phone: string; villageName: string; villageNameHi: string | null };
export type ToolOut = Person & {
  conditionOut: "good" | "worn";
  inspectionOut: ToolInspectionEntry[];
  id: number; code: string; kind: ToolKind; outAt: string; dueOn: string;
  /** What it costs if it comes back today. */
  rentDays: number; lateDays: number; dailyRate: string; rent: string; lateFee: string; deposit: string;
  lastContactAt: string | null;
  lastContactNote: string | null;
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
