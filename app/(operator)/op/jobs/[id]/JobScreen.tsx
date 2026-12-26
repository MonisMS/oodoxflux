"use client";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Camera, Check, Images } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Notice } from "@/components/kit";
import { JobPhotos } from "@/components/JobPhotos";
import { project } from "@/lib/offline/project";
import { loadJob, photoUrl, useOutbox } from "@/lib/offline/store";
import { call } from "@/lib/api-client";
import { useAction } from "@/lib/use-action";
import { jobDisputeSchema, jobFinishSchema, jobFuelSchema, jobStartSchema, type Job, type JobDispute, type JobStage } from "@/shared/schemas/jobs";
import { back, CallOffice, Choice, Field, JobFacts, next, Note, other, Panel, Problem, Reach, useProblemText } from "../../parts";
import { CashPanel } from "./CashPanel";
import { StopJobForm, type StopTarget } from "./breakdown/StopJobForm";
import { MeasureField } from "./MeasureField";
import { shrink } from "./photo";
import { Signature } from "./Signature";
import { TellFarmer } from "./TellFarmer";
import { useJobAction } from "./useJobAction";
import { Waiting } from "./Waiting";

const values = (event: FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  return Object.fromEntries(new FormData(event.currentTarget));
};
/** The server takes no more than this for one job. */
const MOST_PHOTOS = 10;
const number = { inputMode: "decimal", type: "text" } as const;

export function JobScreen({ id }: { id: number }) {
  const { t } = useTranslation();
  const problemText = useProblemText();
  const query = useQuery({ queryKey: ["job", id], queryFn: () => loadJob(id), networkMode: "always", retry: false, refetchInterval: ({ state }) => (state.data?.stage === "finished" ? 15_000 : false) });
  const entries = useOutbox().entries.filter((entry) => entry.jobId === id);
  const job = query.data && project(query.data, entries, photoUrl);
  const [stopping, setStopping] = useState<StopTarget | null>(null);
  // Each step replaces the one before it, so the screen moves to where the new one starts.
  const step = useRef<HTMLDivElement>(null);
  const stage = job?.stage;
  const before = useRef(stage);
  useEffect(() => {
    if (before.current && stage && before.current !== stage) step.current?.scrollIntoView();
    before.current = stage;
  }, [stage]);
  if (stopping)
    return (
      <div className="mx-auto grid max-w-xl gap-3 lg:mx-0">
        <button type="button" onClick={() => setStopping(null)} className={back}>
          <ArrowLeft aria-hidden className="size-5" /> {t("jobs.farmer.cancel")}
        </button>
        <StopJobForm job={stopping} />
      </div>
    );
  return (
    <div className="mx-auto grid max-w-xl gap-6 lg:max-w-none">
      <Link href="/op" className={`${back} -mb-4`}>
        <ArrowLeft aria-hidden className="size-5" /> {t("jobs.back")}
      </Link>
      <Waiting entries={entries} />
      {query.isPending && <p className="text-[1.0625rem] text-muted">{t("jobs.loading")}</p>}
      {!job && query.isError && (
        <>
          <Problem text={problemText(query.error)} />
          <button type="button" className={other} onClick={() => void query.refetch()}>
            {t("jobs.retry")}
          </button>
        </>
      )}
      {job && (
        <div className="grid gap-6 xl:grid-cols-[24rem_minmax(0,1fr)] xl:items-start xl:gap-10 [section+&]:border-t [section+&]:border-line [section+&]:pt-6">
          <div className="grid gap-6 xl:sticky xl:top-8 xl:rounded-xl xl:border xl:border-line xl:bg-surface xl:p-5">
            <section className="grid gap-4">
              <JobFacts job={job} as="h1" />
              {job.note && <Notice tone="warn"><span className="text-[1.0625rem]"><strong className="font-semibold">{t("jobs.note")}</strong> <span className="whitespace-pre-line break-words">{job.note}</span></span></Notice>}
              <Reach job={job} />
              {job.stage === "scheduled" && <TellFarmer job={job} what="coming" />}
            </section>
            <Steps stage={job.stage} />
          </div>
          <div ref={step} className="grid max-w-3xl scroll-mt-4 gap-6">
            {job.stage === "scheduled" && <StartForm job={job} />}
            {(job.stage === "started" || (job.stage === "finished" && job.photos.length === 0)) && <Photos job={job} />}
            {job.stage === "started" && <FinishForm job={job} />}
            {job.stage === "started" && entries.length === 0 && <FixStart job={job} />}
            {job.stage !== "scheduled" && job.stage !== "started" && <FarmerPanel job={job} />}
            {job.stage !== "scheduled" && job.stage !== "started" && <CashPanel job={job} />}
            {job.stage !== "scheduled" && <Fuel job={job} />}
            {job.stage === "started" && job.stop && (
              <button type="button" onClick={() => setStopping({ ...job.stop!, bookingId: job.id, farmerName: job.farmerName, field: job.fieldLabel ?? "", meterStart: Number(job.hourMeterStart) })} className={`${other} text-danger!`}>
                {t("stop.broke")}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

const STEPS = ["offline.step.start", "offline.step.finish", "jobs.stepAgree"];
const DONE: Record<JobStage, number> = { scheduled: 0, started: 1, finished: 2, disputed: 2, agreed: 3 };

/** How far the job is: start, finish, and the farmer's yes. */
function Steps({ stage }: { stage: JobStage }) {
  const { t } = useTranslation();
  return (
    <ol className="grid grid-cols-3 gap-2 text-base">
      {STEPS.map((step, index) => (
        <li
          key={step} aria-current={index === DONE[stage] ? "step" : undefined}
          className={`flex items-start gap-1.5 border-t-4 pt-2 ${index < DONE[stage] ? "border-brand-600 text-brand-700" : index === DONE[stage] ? "border-ink font-semibold" : "border-line text-muted"}`}
        >
          {index < DONE[stage] && <Check aria-hidden size={18} className="mt-0.5 shrink-0" />}
          {t(step)}
        </li>
      ))}
    </ol>
  );
}

function StartForm({ job }: { job: Job }) {
  const { t } = useTranslation();
  const { busy, problem, errorOf, submit } = useJobAction(job);
  return (
    <Panel title={t("jobs.start.title")}>
      <form className="grid gap-4" noValidate onSubmit={(event) => void submit("start", jobStartSchema, values(event))}>
        <Field {...number} name="hourMeterStart" label={t("jobs.start.meter")} hint={t("jobs.start.last", { meter: job.machineMeter })} error={errorOf("hourMeterStart")} />
        <Problem text={problem} />
        <button type="submit" className={next} disabled={busy}>
          {t(busy ? "auth.wait" : "jobs.start.button")}
        </button>
      </form>
    </Panel>
  );
}

function Photos({ job }: { job: Job }) {
  const { t } = useTranslation();
  const { busy, problem, run } = useJobAction(job);
  return (
    <Panel title={t("jobs.photo.title")}>
      {job.photos.length === 0 && <p className="text-[1.0625rem] text-muted">{t("jobs.photo.help")}</p>}
      <JobPhotos photos={job.photos} />
      <Problem text={problem} />
      {job.photos.length < MOST_PHOTOS && <div className={`grid gap-2 ${job.photos.length > 0 ? "grid-cols-2" : ""}`}>{(["camera", "gallery"] as const).map((from) => (
        <label key={from} className={`${from === "camera" && job.photos.length === 0 ? next : other} cursor-pointer has-disabled:opacity-60 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand-600`}>
          {from === "camera" ? <Camera aria-hidden className="size-5" /> : <Images aria-hidden className="size-5" />} {t(busy ? "jobs.photo.saving" : from === "camera" ? "jobs.photo.add" : "jobs.photo.gallery")}
          <input name="choice"
            type="file"
            accept="image/*"
            capture={from === "camera" ? "environment" : undefined}
            className="sr-only"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void run("photos", undefined, () => shrink(file));
            }}
          />
        </label>
      ))}</div>}
    </Panel>
  );
}

function FinishForm({ job }: { job: Job }) {
  const { t } = useTranslation();
  const { busy, problem, errorOf, submit } = useJobAction(job);
  const [stuck, setStuck] = useState<"yes" | "no">("no");
  const [engine, setEngine] = useState<"on" | "off" | null>(null);
  const [reason, setReason] = useState("");
  const [area, setArea] = useState("");
  const [meter, setMeter] = useState("");
  /** Meters have one decimal, so count in tenths. */
  const hours = (Math.round(Number(meter) * 10) - Math.round(Number(job.hourMeterStart) * 10)) / 10;
  const field = job.stop ? Math.round(job.stop.acres * 100) / 100 : null;
  const send = (event: FormEvent<HTMLFormElement>) => {
    const { hourMeterEnd, acres, stuckMinutes } = values(event);
    // Zero minutes would quietly drop the reason, so "yes" needs a number.
    const stuckTime = { stuckMinutes: Number(stuckMinutes) || -1, stuckReason: reason, stuckEngineOn: engine === null ? undefined : engine === "on" };
    void submit("finish", jobFinishSchema, { hourMeterEnd, acres, ...(stuck === "yes" ? stuckTime : {}) });
  };
  return (
    <Panel title={t("jobs.finish.title")}>
      <form className="grid gap-6" noValidate onSubmit={send}>
        <Field {...number} name="hourMeterEnd" label={t("jobs.finish.meter")} value={meter} onChange={(event) => setMeter(event.target.value)}
          hint={hours > 0 ? `${t("jobs.finish.started", { meter: job.hourMeterStart })} · ${t("jobs.finish.ran", { hours })}` : t("jobs.finish.started", { meter: job.hourMeterStart })} error={errorOf("hourMeterEnd")} />
        <Field {...number} name="acres" label={t("jobs.finish.acres")} value={area} onChange={(event) => setArea(event.target.value)} error={errorOf("acres")} />
        {field !== null && Number(area) > field * 1.1 && <Note tone="warn" role="status">{t("jobs.finish.tooBig", { acres: field })}</Note>}
        <MeasureField onMeasured={setArea} whole={field} />
        <Choice
          label={t("jobs.finish.stuck")} name="stuck" value={stuck} onChange={setStuck}
          options={[{ value: "no", label: t("jobs.finish.no") }, { value: "yes", label: t("jobs.finish.yes") }]}
        />
        {stuck === "yes" && (
          <>
            <Field name="stuckMinutes" type="text" inputMode="numeric" label={t("jobs.finish.minutes")} error={errorOf("stuckMinutes")} />
            <div className="grid gap-2">
              <Field name="stuckReason" label={t("jobs.finish.reason")} value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} error={errorOf("stuckReason")} />
              <div className="flex flex-wrap gap-2">
                {Object.values(t("jobs.finish.reasons", { returnObjects: true }) as Record<string, string>).map((text) => (
                  <button key={text} type="button" className={other} onClick={() => setReason(text)}>
                    {text}
                  </button>
                ))}
              </div>
            </div>
            <Choice
              label={t("jobs.finish.engine")} name="engine" value={engine} onChange={setEngine} error={errorOf("stuckEngineOn")}
              options={[{ value: "on", label: t("jobs.finish.on") }, { value: "off", label: t("jobs.finish.off") }]}
            />
          </>
        )}
        <Problem text={problem} />
        {/* The photo comes first, so it holds the green button until there is one. */}
        <button type="submit" className={job.photos.length > 0 ? next : other} disabled={busy}>
          {t(busy ? "auth.wait" : "jobs.finish.button")}
        </button>
      </form>
    </Panel>
  );
}

/** A start reading typed too high would refuse the true end reading. This needs signal. */
function FixStart({ job }: { job: Job }) {
  const { t } = useTranslation();
  const { busy, problem, run, errorOf } = useAction("job");
  const [open, setOpen] = useState(false);
  const [bad, setBad] = useState("");
  if (!open)
    return (
      <button type="button" className="min-h-11 justify-self-start text-[1.0625rem] font-medium text-brand-700 underline" onClick={() => setOpen(true)}>
        {t("jobs.start.wrong", { meter: job.hourMeterStart })}
      </button>
    );
  function send(event: FormEvent<HTMLFormElement>) {
    const checked = jobStartSchema.safeParse(values(event));
    setBad(checked.success ? "" : checked.error.issues[0]!.message);
    if (checked.success) void run(() => call(`/api/jobs/${job.id}/start-meter`, { body: checked.data }), () => setOpen(false));
  }
  return (
    <Panel title={t("jobs.start.fix")}>
      <form className="grid gap-4" noValidate onSubmit={send}>
        <Field {...number} name="hourMeterStart" label={t("jobs.start.meter")} hint={t("jobs.start.last", { meter: job.machineMeter })} error={bad ? t(bad) : errorOf("hourMeterStart")} />
        <Problem text={problem} />
        <button type="submit" className={next} disabled={busy}>{t(busy ? "auth.wait" : "jobs.start.fixSave")}</button>
        <button type="button" className={other} disabled={busy} onClick={() => setOpen(false)}>{t("jobs.farmer.cancel")}</button>
      </form>
    </Panel>
  );
}

function FarmerPanel({ job }: { job: Job }) {
  const { t } = useTranslation();
  const { busy, problem, errorOf, submit, run } = useJobAction(job);
  const [wrong, setWrong] = useState(false);
  const [about, setAbout] = useState<JobDispute["about"] | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [signature, setSignature] = useState<string | null>(null);
  // Meters have one decimal, so count in tenths.
  const hours = (Math.round(Number(job.hourMeterEnd) * 10) - Math.round(Number(job.hourMeterStart) * 10)) / 10;
  const facts = [
    [t("jobs.farmer.acres"), job.acres],
    [t("jobs.farmer.meter"), `${job.hourMeterStart} → ${job.hourMeterEnd}`],
    [t("jobs.farmer.hours"), hours],
    ...(job.stuckMinutes ? [[t("jobs.farmer.stuck"), `${t("jobs.farmer.minutes", { n: job.stuckMinutes })} · ${job.stuckReason}`]] : []),
  ];
  return (
    <Panel title={job.stage === "finished" ? t("jobs.farmer.title") : t(`jobs.stage.${job.stage}`)}>
      <dl className="divide-y divide-line">
        {facts.map(([label, value]) => (
          <div key={label} className="flex flex-wrap items-baseline justify-between gap-x-4 py-2.5 first:pt-0">
            <dt className="text-[1.0625rem] text-muted">{label}</dt>
            <dd className="text-xl font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <JobPhotos photos={job.photos} />
      {job.stage === "agreed" && <Note tone="good">{t(job.agreedBy ? "review.byOffice" : "jobs.farmer.agreed", job.agreedBy ?? {})}</Note>}
      {job.stage === "disputed" && <><Note tone="bad">{t("jobs.farmer.disputed")}</Note><CallOffice /></>}
      {job.stage !== "finished" && <Link href="/op" className={next}>{t("stop.back")}</Link>}
      {job.stage === "finished" && job.settled && <Note tone="warn">{t(job.settled.changed ? "review.toldChanged" : "review.toldKept", { reason: job.settled.reason })}</Note>}
      {job.stage === "finished" && job.photos.length > 0 && !wrong && (
        <>
          <p className="text-lg font-semibold">{t("jobs.farmer.question", { name: job.farmerName })}</p>
          <Signature onSigned={setSignature} />
          <label className="flex min-h-12 items-center gap-3 text-[1.0625rem]">
            <input name="confirmed" type="checkbox" className="size-6 shrink-0 accent-brand-600" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
            {t("jobs.farmer.confirmBox")}
          </label>
          <Problem text={problem} />
          <button type="button" className={next} disabled={busy || (!signature && !confirmed)}
            onClick={() => void run("agree", { confirmed: true, ...(signature && { signatureDataUrl: signature }) })}>
            {t(busy ? "auth.wait" : "jobs.farmer.agree")}
          </button>
          <button type="button" className={`${other} text-danger!`} disabled={busy} onClick={() => { setWrong(true); setSignature(null); }}>
            {t("jobs.farmer.disagree")}
          </button>
          <TellFarmer job={job} what="check" />
        </>
      )}
      {job.stage === "finished" && job.photos.length > 0 && wrong && (
        <form
          className="grid gap-4" noValidate
          onSubmit={(event) => {
            const note = String(values(event).note).trim();
            void submit("dispute", jobDisputeSchema, { about: about ?? undefined, ...(note ? { note } : {}) });
          }}
        >
          <Choice
            label={t("jobs.farmer.what")} name="about" value={about} onChange={setAbout} error={errorOf("about")}
            options={[
              { value: "acres", label: t("jobs.farmer.acresWrong") },
              { value: "stuck_time", label: t("jobs.farmer.stuckWrong") },
              { value: "other", label: t("jobs.farmer.other") },
            ]}
          />
          <Field name="note" label={t("jobs.farmer.note")} maxLength={300} error={errorOf("note")} />
          <Problem text={problem} />
          <button type="submit" className={next} disabled={busy}>
            {t(busy ? "auth.wait" : "jobs.farmer.send")}
          </button>
          <button type="button" className={other} disabled={busy} onClick={() => setWrong(false)}>
            {t("jobs.farmer.cancel")}
          </button>
        </form>
      )}
    </Panel>
  );
}

function Fuel({ job }: { job: Job }) {
  const { t } = useTranslation();
  const { busy, problem, errorOf, submit } = useJobAction(job);
  const [open, setOpen] = useState(false);
  return (
    <Panel title={t("jobs.fuel.title")}>
      {job.fuel.length > 0 && (
        <ul className="divide-y divide-line text-[1.0625rem] [&>li]:py-2">
          {job.fuel.map((fill) => (
            <li key={fill.id}>{t("jobs.fuel.row", { litres: fill.litres, amount: fill.amount, meter: fill.hourMeter })}</li>
          ))}
        </ul>
      )}
      {!open && (
        <button type="button" className={other} onClick={() => setOpen(true)}>
          {t("jobs.fuel.add")}
        </button>
      )}
      {open && (
        <form
          className="grid gap-4" noValidate
          onSubmit={(event) => void submit("fuel", jobFuelSchema, values(event)).then((saved) => saved && setOpen(false))}
        >
          <Field {...number} name="litres" label={t("jobs.fuel.litres")} error={errorOf("litres")} />
          <Field {...number} name="amount" label={t("jobs.fuel.amount")} error={errorOf("amount")} />
          <Field {...number} name="hourMeter" label={t("jobs.fuel.meter")} hint={t("jobs.finish.started", { meter: job.hourMeterStart })} error={errorOf("hourMeter")} />
          <Problem text={problem} />
          <button type="submit" className={next} disabled={busy}>
            {t(busy ? "auth.wait" : "jobs.fuel.save")}
          </button>
          <button type="button" className={other} disabled={busy} onClick={() => setOpen(false)}>{t("jobs.farmer.cancel")}</button>
        </form>
      )}
    </Panel>
  );
}
