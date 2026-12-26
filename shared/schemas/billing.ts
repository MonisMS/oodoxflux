import { z } from "zod";
import { idSchema } from "./bookings";

// Messages are keys in locales/.
const amount = (max: number) =>
  z
    .union([z.string(), z.number()], { error: "khata.errors.amount" })
    .transform(String)
    .pipe(z.string().trim().regex(/^\d{1,8}(\.\d{1,2})?$/, { error: "khata.errors.amount" }))
    .refine((value) => Number(value) > 0 && Number(value) <= max, { error: "khata.errors.amount" });
/** Made once for each form that is opened, so a second tap or a resend is saved only once. */
const key = z.uuid();

export const invoiceSchema = z.object({
  farmerId: idSchema,
  jobCardIds: z.array(idSchema).min(1, { error: "khata.errors.jobs" }).max(50),
});
export const voidSchema = z.object({ reason: z.string().trim().min(3, { error: "khata.errors.reason" }).max(300, { error: "khata.errors.reason" }) });

export const PAYMENT_METHODS = ["cash", "upi", "bank_transfer"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
/** Capitals without spaces, so one reference typed two ways is still the same. */
export const referenceSchema = z.string().max(60, { error: "khata.errors.reference" }).transform((text) => text.replace(/\s/g, "").toUpperCase());
export const REFERENCE = /^[A-Z0-9]{6,35}$/;

export const paymentSchema = z
  .object({
    farmerId: idSchema,
    amount: amount(10_000_000),
    method: z.enum(PAYMENT_METHODS, { error: "khata.errors.method" }),
    reference: referenceSchema.optional(),
    key,
  })
  .refine((payment) => payment.method !== "upi" || REFERENCE.test(payment.reference ?? ""), { error: "khata.errors.reference", path: ["reference"] });
export const fieldCashSchema = z.object({ amount: amount(200_000), key });
export const khataSearchSchema = z.object({ search: z.string().trim().max(60).default("") });

export type PaymentInput = z.infer<typeof paymentSchema>;
export type FieldCashInput = z.infer<typeof fieldCashSchema>;

/** One job card of a job. A job split by a breakdown has several. */
export type BillPart = {
  jobCardId: number | null;
  bookingId: number;
  serviceName: string;
  serviceNameHi: string | null;
  fieldLabel: string | null;
  machineCode: string | null;
  doneAt: string | null;
  acres: string | null;
  meterHours: string | null;
  stuckMinutes: number | null;
  unit: "hour" | "acre";
  quantity: string | null;
  rate: string;
  minimumCharge: string | null;
  minimumAdjustment: string | null;
  amount: string | null;
  /** agreed: can be billed. disputed: the office must settle it. waiting: the work or the farmer's yes is not there yet. */
  state: "agreed" | "disputed" | "waiting";
  /** Staff agreed for the farmer. */
  agreedByOffice: boolean;
  /** The live bill it is on. */
  invoiceId: number | null;
};
/** Everything done under one booking, on however many machines. It goes on one bill. */
export type BillJob = {
  farmerId: number;
  parts: BillPart[];
  ready: boolean;
  total: string;
  /** Set when the acres done differ from the acres booked by more than 15%. */
  acresWarning: { done: string; booked: string } | null;
};
export type KhataFarmer = {
  id: number; name: string; phone: string; villageName: string; villageNameHi: string | null;
  billed: string; paid: string; due: string; overdueSince: string | null;
  /** The day the farmer said they will pay. */
  promisedOn: string | null;
};
export type CashWithOperator = { id: number; amount: string; collectedAt: string; operator: string; farmerId: number; farmerName: string };
export type KhataList = { farmers: (KhataFarmer & { readyJobs: number })[]; cash: CashWithOperator[] };
export type InvoiceLineKind = "job" | "minimum" | "stuck" | "tool" | "other";
export type ToolDepositSummary = { code: string; held: string; fromDeposit: string; extra: string; refunded: string };
export type InvoiceLine = {
  id: number; description: string; quantity: string; unit: "hour" | "acre" | "day" | "item"; rate: string; amount: string;
  lineKind: InvoiceLineKind;
  /** Null for tools and other lines that are not a machine job. */
  job: { serviceName: string; serviceNameHi: string | null; fieldLabel: string | null; machineCode: string; doneAt: string; acres: string | null; meterStart: string; meterEnd: string; meterHours: string } | null;
};
export type Invoice = {
  id: number; invoiceNo: string; issuedOn: string; dueOn: string; taxNote: string; voidReason: string | null;
  total: string;
  /** Payments go to the farmer's account and settle the oldest bill first. */
  paid: string;
  lines: InvoiceLine[];
  toolDeposits?: ToolDepositSummary[];
};
export type KhataPayment = { id: number; amount: string; method: PaymentMethod; reference: string | null; receivedAt: string; receivedBy: string; cancelReason: string | null };
export type FarmerKhata = { farmer: KhataFarmer; jobs: BillJob[]; invoices: Invoice[]; payments: KhataPayment[] };
/** Null takes the promise back. */
export const promiseSchema = z.object({ day: z.iso.date("khata.promise.badDay").nullable() });
export type PromiseInput = z.infer<typeof promiseSchema>;
export type FieldCash = { id: number; amount: string; collectedAt: string; handedOver: boolean };

/** What Razorpay's window needs to open. The amount is in paise. */
export type OnlineOrder = { key: string; orderId: string; amount: number; name: string; phone: string };
/** What Razorpay's window gives back after a payment. */
export const onlinePaidSchema = z.object({
  orderId: z.string().regex(/^order_\w{6,40}$/),
  paymentId: z.string().regex(/^pay_\w{6,31}$/),
  signature: z.string().regex(/^[0-9a-f]{64}$/),
});
export type OnlinePaid = z.infer<typeof onlinePaidSchema>;
