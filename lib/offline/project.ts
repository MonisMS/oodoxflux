import { ApiError } from "@/lib/api-client";
import { FUEL_METER_SLIP, type Job, type JobDispute, type JobFinish, type JobFuel, type JobStage, type StopJob } from "@/shared/schemas/jobs";

// What a job looks like once the work saved on this phone is counted in. The server still checks everything when it
// arrives: this only shows the operator the right next step, and catches typing slips while they are at the field.

export type Action = "start" | "photos" | "fuel" | "finish" | "breakdown" | "agree" | "dispute" | "cash";

/** One thing the operator did that the office does not have yet. */
export interface Entry {
  seq: number;
  /** Only this operator's login may send it. */
  user: number;
  /** The booking's id. */
  jobId: number;
  farmerName: string;
  action: Action;
  body?: unknown;
  photo?: Blob;
  doneAt: number;
  /** Set when the server refused it. Nothing more for that job is sent until it is put right. */
  refused?: { code: string; message: string; fields: Record<string, string> };
}

const tidy = (value: string) => String(Number(value));

export function stageAfter(stage: JobStage, entries: Entry[]): JobStage {
  for (const { action } of entries) {
    if (action === "start" && stage === "scheduled") stage = "started";
    else if ((action === "finish" || action === "breakdown") && stage === "started") stage = "finished";
    else if (action === "agree" && stage === "finished") stage = "agreed";
    else if (action === "dispute" && stage === "finished") stage = "disputed";
  }
  return stage;
}

/** Null when the machine broke down before any work: that booking is cancelled and the field gets a new one. */
export function project(job: Job, entries: Entry[], photoUrl: (entry: Entry) => string): Job | null {
  let now = job;
  for (const entry of entries) {
    const stage = stageAfter(now.stage, [entry]);
    const moved = stage !== now.stage;
    if (entry.action === "photos") now = { ...now, photos: [...now.photos, { id: -entry.seq, url: photoUrl(entry) }] };
    if (entry.action === "fuel") {
      const fill = entry.body as JobFuel;
      now = { ...now, fuel: [...now.fuel, { id: -entry.seq, litres: tidy(fill.litres), amount: fill.amount, hourMeter: fill.hourMeter }] };
    }
    if (!moved) continue;
    if (entry.action === "start") now = { ...now, hourMeterStart: (entry.body as { hourMeterStart: string }).hourMeterStart };
    if (entry.action === "finish") {
      const work = entry.body as JobFinish;
      const stuck = work.stuckMinutes > 0;
      now = {
        ...now, hourMeterEnd: work.hourMeterEnd, acres: tidy(work.acres), stuckMinutes: work.stuckMinutes,
        stuckReason: stuck ? (work.stuckReason ?? null) : null, stuckEngineOn: stuck ? (work.stuckEngineOn ?? null) : null,
      };
    }
    if (entry.action === "breakdown") {
      const work = entry.body as StopJob;
      if (work.acresDone === 0) return null;
      now = { ...now, hourMeterEnd: String(work.meterEnd), acres: String(work.acresDone), stuckMinutes: 0 };
    }
    if (entry.action === "agree") now = { ...now, agreedAt: new Date(entry.doneAt).toISOString() };
    if (entry.action === "dispute") {
      const dispute = entry.body as JobDispute;
      now = { ...now, dispute: { about: dispute.about, note: dispute.note ?? null } };
    }
    now = { ...now, stage };
  }
  return now;
}

const refuse = (code: string, fields: Record<string, string> = {}): never => {
  throw new ApiError(409, code, "Check the form and try again.", fields);
};

/** The server's own checks that a phone can also make. Throws the same errors, so the forms show them the same way. */
export function checkEntry(job: Job, action: Action, body: unknown, otherJobRunning: boolean) {
  if (action === "start" && otherJobRunning) refuse("FINISH_OTHER_JOB");
  if (action === "fuel") {
    const meter = Number((body as JobFuel).hourMeter);
    if (meter < Number(job.hourMeterStart)) refuse("METER_ORDER", { hourMeter: "jobs.errors.meterOrder" });
    if (meter > Number(job.hourMeterEnd ?? job.hourMeterStart) + FUEL_METER_SLIP) refuse("METER_TOO_HIGH", { hourMeter: "jobs.errors.meterTooHigh" });
  }
  if (action === "finish") {
    const work = body as JobFinish;
    const hours = Number(work.hourMeterEnd) - Number(job.hourMeterStart);
    if (hours < 0) refuse("METER_ORDER", { hourMeterEnd: "jobs.errors.meterOrder" });
    if (hours === 0) refuse("METER_NOT_MOVED", { hourMeterEnd: "jobs.errors.meterNotMoved" });
    if (work.stuckEngineOn && work.stuckMinutes > Math.round(hours * 60)) refuse("STUCK_TOO_LONG", { stuckMinutes: "jobs.errors.stuckTooLong" });
    if (job.photos.length === 0) refuse("PHOTO_NEEDED");
  }
  if (action === "breakdown") {
    const work = body as StopJob;
    if (work.meterEnd < Number(job.hourMeterStart)) refuse("METER_ORDER", { meterEnd: "stop.err.meterEnd" });
    if (job.stop && job.stop.acres - work.acresDone < 0.005) refuse("FIELD_DONE", { acresDone: "stop.err.acresDone" });
  }
}
