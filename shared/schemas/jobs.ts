import { z } from "zod";
import { idSchema, parseStrictNumber } from "./bookings";

// Messages are keys in locales/, because operators read them in Hindi.
/** A number kept as text, so meters, acres and money are never rounded by JavaScript. */
const decimal = (places: number, error: string) =>
  z
    .union([z.string(), z.number()], { error })
    .transform(String)
    .pipe(z.string().trim().regex(new RegExp(`^\\d{1,7}(\\.\\d{1,${places}})?$`), { error }));
const positive = (places: number, max: number, error: string) =>
  decimal(places, error).refine((value) => Number(value) > 0 && Number(value) <= max, { error });
const meter = decimal(1, "jobs.errors.meter");

export const FUEL_METER_SLIP = 24;
export const jobListSchema = z.object({ date: z.iso.date() });
export const jobStartSchema = z.object({ hourMeterStart: meter });
export const jobFuelSchema = z.object({
  litres: positive(1, 500, "jobs.errors.litres"),
  amount: positive(2, 99_999, "jobs.errors.amount"),
  hourMeter: meter,
  key: z.uuid().optional(),
});
export const jobFinishSchema = z
  .object({
    hourMeterEnd: meter,
    acres: positive(2, 500, "jobs.errors.acres"),
    stuckMinutes: z.preprocess(parseStrictNumber, z.number({ error: "jobs.errors.stuckMinutes" }).int({ error: "jobs.errors.stuckMinutes" })
      .min(0, { error: "jobs.errors.stuckMinutes" }).max(1440, { error: "jobs.errors.stuckMinutes" }).default(0)),
    stuckReason: z.string().trim().max(300, { error: "jobs.errors.tooLong" }).optional(),
    /** With the engine off, the meter did not count the stuck time, so the bill must not take it off again. */
    stuckEngineOn: z.boolean().optional(),
  })
  .superRefine((job, context) => {
    if (job.stuckMinutes === 0) return;
    if (!job.stuckReason) context.addIssue({ code: "custom", path: ["stuckReason"], message: "jobs.errors.stuckReason" });
    if (job.stuckEngineOn === undefined) context.addIssue({ code: "custom", path: ["stuckEngineOn"], message: "jobs.errors.stuckEngineOn" });
  });

export const DISPUTE_ABOUT = ["acres", "stuck_time", "other"] as const;
export const jobDisputeSchema = z
  .object({
    about: z.enum(DISPUTE_ABOUT, { error: "jobs.errors.about" }),
    note: z.string().trim().max(300, { error: "jobs.errors.tooLong" }).optional(),
  })
  .refine((dispute) => dispute.about !== "other" || dispute.note, { error: "jobs.errors.note", path: ["note"] });

/** The farmer's answer on their own phone. A no says what is wrong. */
export const jobAnswerSchema = z.object({ agree: z.boolean(), dispute: jobDisputeSchema.optional() })
  .refine((answer) => answer.agree === (answer.dispute === undefined), { error: "jobs.errors.about", path: ["dispute"] });

export const jobAgreeSchema = z
  .object({
    signatureDataUrl: z.string().startsWith("data:image/png;base64,").max(700_000).optional(),
    confirmed: z.boolean().optional(),
  })
  .refine((value) => Boolean(value.signatureDataUrl) || value.confirmed === true, {
    error: "jobs.errors.confirmRequired",
  });

export type JobAgree = z.infer<typeof jobAgreeSchema>;
export type JobFuel = z.infer<typeof jobFuelSchema>;
export type JobFinish = z.infer<typeof jobFinishSchema>;
export type JobDispute = z.infer<typeof jobDisputeSchema>;

/** scheduled → started → finished → agreed, or disputed until the office settles it. */
export type JobStage = "scheduled" | "started" | "finished" | "agreed" | "disputed";

/** A job as the operator sees it. `id` is the booking's id: a booking has one job. */
export type JobSummary = {
  id: number;
  stage: JobStage;
  startsAt: string;
  endsAt: string;
  serviceName: string;
  serviceNameHi: string | null;
  farmerName: string;
  farmerPhone: string;
  villageName: string;
  villageNameHi: string | null;
  fieldLabel: string | null;
  fieldAcres: string | null;
  machineCode: string;
  /** What the tractor pulls on this job, such as a seed drill. Copies saved by an older version do not have this or the place. */
  pulls?: string | null;
  /** The middle of the village. */
  latitude?: number;
  longitude?: number;
  /** The machine's last known meter reading. */
  machineMeter: string;
};
export type Job = JobSummary & {
  /** What the office wrote for the operator. Missing on a job this phone saved before notes were sent. */
  note?: string | null;
  /** The job card, made at the start. The breakdown form uses it. */
  cardId: number | null;
  hourMeterStart: string | null;
  hourMeterEnd: string | null;
  acres: string | null;
  stuckMinutes: number | null;
  stuckReason: string | null;
  stuckEngineOn: boolean | null;
  agreedAt: string | null;
  dispute: { about: (typeof DISPUTE_ABOUT)[number] | null; note: string | null } | null;
  /** Set once the office has checked the job. `changed` is false when the record was kept as it was. */
  settled: { reason: string; changed: boolean } | null;
  /** Set when staff agreed for the farmer. */
  agreedBy: { name: string; reason: string } | null;
  fuel: { id: number; litres: string; amount: string; hourMeter: string }[];
  photos: { id: number; url: string }[];
  /** What the breakdown form needs, so it also opens without signal. Null when the job has no field. */
  stop: { acres: number; machines: { id: number; code: string; type: string }[] } | null;
};

/** What the operator enters when a machine breaks down in the middle of a field. */
export const stopJobSchema = z.object({
  /** The machine that broke: the tractor or what it pulls. */
  machineId: idSchema,
  meterEnd: z.preprocess(parseStrictNumber, z.number({ error: "fieldErrors.meter" }).min(0, { error: "fieldErrors.meter" }).max(99_999_999, { error: "fieldErrors.tooLarge" }).multipleOf(0.1, { error: "fieldErrors.meter" })),
  /** 0 when no work was done. */
  acresDone: z.preprocess(parseStrictNumber, z.number({ error: "fieldErrors.acres" }).min(0, { error: "fieldErrors.acres" }).max(500, { error: "fieldErrors.tooLarge" }).multipleOf(0.01, { error: "fieldErrors.acres" })),
  note: z.string({ error: "fieldErrors.wrong" }).trim().min(3, { error: "fieldErrors.wrong" }).max(300, { error: "fieldErrors.noteLong" }),
});
export type StopJob = z.infer<typeof stopJobSchema>;

export interface StopJobResult {
  acresDone: number;
  acresLeft: number;
  /** The linked booking for the rest of the field. */
  nextBookingId: number;
  /** Null while it waits in the queue. */
  next: { startsAt: string; machines: string[]; operator: string | null } | null;
}
