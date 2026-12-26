"use client";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Camera, Phone } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type PointerEvent } from "react";
import { useTranslation } from "react-i18next";
import { JobPhotos } from "@/components/JobPhotos";
import { project } from "@/lib/offline/project";
import { loadJob, photoUrl, useOutbox } from "@/lib/offline/store";
import { ui } from "@/lib/ui";
import { jobDisputeSchema, jobFinishSchema, jobFuelSchema, jobStartSchema, type Job, type JobDispute } from "@/shared/schemas/jobs";
import { Choice, Field, JobFacts, Panel, Problem, useProblemText } from "../../parts";
import { CashPanel } from "./CashPanel";
import { StopJobForm, type StopTarget } from "./breakdown/StopJobForm";
import { shrink } from "./photo";
import { useJobAction } from "./useJobAction";
import { Waiting } from "./Waiting";

const big = `${ui.primary} min-h-16 w-full text-xl`;
const values = (event: FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  return Object.fromEntries(new FormData(event.currentTarget));
};
const number = { inputMode: "decimal", type: "text" } as const;

export function JobScreen({ id }: { id: number }) {
  const { t } = useTranslation();
  const problemText = useProblemText();
  const query = useQuery({ queryKey: ["job", id], queryFn: () => loadJob(id), networkMode: "always", retry: false });
  const entries = useOutbox().entries.filter((entry) => entry.jobId === id);
  const job = query.data && project(query.data, entries, photoUrl);
  const [stopping, setStopping] = useState<StopTarget | null>(null);
  if (stopping)
    return (
      <div className="mx-auto grid max-w-xl gap-4">
        <button type="button" onClick={() => setStopping(null)} className="inline-flex min-h-11 items-center gap-2 justify-self-start text-lg font-semibold text-brand-700">
          <ArrowLeft aria-hidden className="size-5" /> {t("jobs.farmer.cancel")}
        </button>
        <StopJobForm job={stopping} />
      </div>
    );
  return (
    <div className="mx-auto grid max-w-xl gap-4">
      <Link href="/op" className="inline-flex min-h-11 items-center gap-2 justify-self-start text-lg font-semibold text-brand-700">
        <ArrowLeft aria-hidden className="size-5" /> {t("jobs.back")}
      </Link>
      <Waiting entries={entries} />
      {query.isPending && <p className="text-lg">{t("jobs.loading")}</p>}
      {!job && query.isError && (
        <>
          <Problem text={problemText(query.error)} />
          <button type="button" className={ui.secondary} onClick={() => void query.refetch()}>
            {t("jobs.retry")}
          </button>
        </>
      )}
      {job && (
        <>
          <section className={`${ui.card} grid gap-3 p-4`}>
            <JobFacts job={job} />
            <a href={`tel:${job.farmerPhone}`} className={`${ui.secondary} min-h-14 bg-brand-50! text-lg text-brand-700!`}>
              <Phone aria-hidden className="size-5" /> {t("jobs.call")}
            </a>
          </section>
          {job.stage === "scheduled" && <StartForm job={job} />}
          {(job.stage === "started" || (job.stage === "finished" && job.photos.length === 0)) && <Photos job={job} />}
          {job.stage === "started" && <FinishForm job={job} />}
          {job.stage !== "scheduled" && job.stage !== "started" && <FarmerPanel job={job} />}
          {job.stage !== "scheduled" && job.stage !== "started" && <CashPanel job={job} />}
          {job.stage !== "scheduled" && <Fuel job={job} />}
          {job.stage === "started" && job.stop && (
            <button type="button" onClick={() => setStopping({ ...job.stop!, bookingId: job.id, farmerName: job.farmerName, field: job.fieldLabel ?? "", meterStart: Number(job.hourMeterStart) })} className={`${ui.secondary} min-h-14 border-red-200! bg-danger-50! text-lg text-danger!`}>
              {t("stop.broke")}
            </button>
          )}
        </>
      )}
    </div>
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
        <button type="submit" className={big} disabled={busy}>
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
      {job.photos.length === 0 && <p className="text-lg">{t("jobs.photo.help")}</p>}
      <JobPhotos photos={job.photos} />
      <Problem text={problem} />
      <label className={`${ui.secondary} min-h-16 cursor-pointer border-2 border-brand-600 text-xl has-disabled:opacity-60 has-focus-visible:outline-3 has-focus-visible:outline-brand-600`}>
        <Camera aria-hidden className="size-6" /> {t(busy ? "jobs.photo.saving" : "jobs.photo.add")}
        <input
          type="file"
          accept="image/*"
          capture="environment"
          className="sr-only"
          disabled={busy}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void run("photos", undefined, () => shrink(file));
          }}
        />
      </label>
    </Panel>
  );
}

function FinishForm({ job }: { job: Job }) {
  const { t } = useTranslation();
  const { busy, problem, errorOf, submit } = useJobAction(job);
  const [stuck, setStuck] = useState<"yes" | "no">("no");
  const [engine, setEngine] = useState<"on" | "off" | null>(null);
  const [reason, setReason] = useState("");
  const send = (event: FormEvent<HTMLFormElement>) => {
    const { hourMeterEnd, acres, stuckMinutes } = values(event);
    // Zero minutes would quietly drop the reason, so "yes" needs a number.
    const stuckTime = { stuckMinutes: Number(stuckMinutes) || -1, stuckReason: reason, stuckEngineOn: engine === null ? undefined : engine === "on" };
    void submit("finish", jobFinishSchema, { hourMeterEnd, acres, ...(stuck === "yes" ? stuckTime : {}) });
  };
  return (
    <Panel title={t("jobs.finish.title")}>
      <form className="grid gap-5" noValidate onSubmit={send}>
        <Field {...number} name="hourMeterEnd" label={t("jobs.finish.meter")} hint={t("jobs.finish.started", { meter: job.hourMeterStart })} error={errorOf("hourMeterEnd")} />
        <Field {...number} name="acres" label={t("jobs.finish.acres")} error={errorOf("acres")} />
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
                  <button key={text} type="button" className={ui.secondary} onClick={() => setReason(text)}>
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
        <button type="submit" className={big} disabled={busy}>
          {t(busy ? "auth.wait" : "jobs.finish.button")}
        </button>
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
  const [hasStroke, setHasStroke] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const showSignPad = job.stage === "finished" && job.photos.length > 0 && !wrong;
  const initCanvas = (canvas: HTMLCanvasElement | null) => {
    if (!canvas) return;
    const dpr = Math.max(window.devicePixelRatio || 1, 1);
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(Math.round(rect.width), 280);
    const height = Math.max(Math.round(rect.height), 144);
    const scaledWidth = Math.round(width * dpr);
    const scaledHeight = Math.round(height * dpr);
    if (canvas.width !== scaledWidth || canvas.height !== scaledHeight) {
      canvas.width = scaledWidth;
      canvas.height = scaledHeight;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = "#111827";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
  };
  useEffect(() => {
    if (!showSignPad) return;
    initCanvas(canvasRef.current);
  }, [showSignPad]);
  const clearCanvas = () => {
    initCanvas(canvasRef.current);
    setHasStroke(false);
  };
  const toggleDisagree = (next: boolean) => {
    drawingRef.current = false;
    setHasStroke(false);
    setWrong(next);
  };
  const point = (canvas: HTMLCanvasElement, clientX: number, clientY: number) => {
    const rect = canvas.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  };
  const startDraw = (e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    canvas.setPointerCapture(e.pointerId);
    const p = point(canvas, e.clientX, e.clientY);
    ctx.strokeStyle = "#111827";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    drawingRef.current = true;
  };
  const moveDraw = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const p = point(canvas, e.clientX, e.clientY);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    if (!hasStroke) setHasStroke(true);
  };
  const endDraw = () => { drawingRef.current = false; };
  const agreeWithProof = () => {
    if (hasStroke && canvasRef.current) {
      void run("agree", { signatureDataUrl: canvasRef.current.toDataURL("image/png"), confirmed: true });
    } else if (confirmed) {
      void run("agree", { confirmed: true });
    }
  };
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
      <dl className="grid gap-3">
        {facts.map(([label, value]) => (
          <div key={label} className="border-b border-line pb-2">
            <dt className="text-base text-muted">{label}</dt>
            <dd className="text-2xl font-bold">{value}</dd>
          </div>
        ))}
      </dl>
      <JobPhotos photos={job.photos} />
      {job.stage === "agreed" && <p className="rounded-xl bg-brand-100 p-4 text-lg font-semibold text-brand-800">{t(job.agreedBy ? "review.byOffice" : "jobs.farmer.agreed", job.agreedBy ?? {})}</p>}
      {job.stage === "disputed" && <p className="rounded-xl bg-danger-50 p-4 text-lg font-semibold text-danger">{t("jobs.farmer.disputed")}</p>}
      {job.stage === "finished" && job.settled && <p className="rounded-xl bg-gold-50 p-4 text-lg text-gold-700">{t(job.settled.changed ? "review.toldChanged" : "review.toldKept", { reason: job.settled.reason })}</p>}
      {showSignPad && (
        <>
          <p className="text-xl font-semibold">{t("jobs.farmer.question", { name: job.farmerName })}</p>
          <div className="grid gap-2">
            <div className="flex items-center justify-between text-sm font-medium">
              <span>{t("jobs.farmer.signature")}</span>
              {hasStroke && (
                <button type="button" className="text-brand-700 underline" onClick={clearCanvas}>
                  {t("jobs.farmer.clearSign")}
                </button>
              )}
            </div>
            <canvas
              ref={canvasRef}
              width={560}
              height={144}
              className="h-36 w-full touch-none rounded-xl border border-line bg-white"
              onPointerDown={startDraw}
              onPointerMove={moveDraw}
              onPointerUp={endDraw}
              onPointerCancel={endDraw}
              onLostPointerCapture={endDraw}
            />
          </div>
          <label className="flex items-start gap-3 rounded-xl bg-canvas p-3 text-base">
            <input
              type="checkbox"
              className="mt-1 size-5 shrink-0 accent-brand-600"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            <span>{t("jobs.farmer.confirmBox")}</span>
          </label>
          <Problem text={problem} />
          <button type="button" className={big} disabled={busy || (!hasStroke && !confirmed)} onClick={agreeWithProof}>
            {t(busy ? "auth.wait" : "jobs.farmer.agree")}
          </button>
          <button type="button" className={`${ui.secondary} min-h-16 text-xl text-danger`} disabled={busy} onClick={() => toggleDisagree(true)}>
            {t("jobs.farmer.disagree")}
          </button>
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
          <button type="submit" className={big} disabled={busy}>
            {t(busy ? "auth.wait" : "jobs.farmer.send")}
          </button>
          <button type="button" className={`${ui.secondary} min-h-14 text-lg`} disabled={busy} onClick={() => toggleDisagree(false)}>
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
        <ul className="grid gap-1 text-lg">
          {job.fuel.map((fill) => (
            <li key={fill.id}>{t("jobs.fuel.row", { litres: fill.litres, amount: fill.amount, meter: fill.hourMeter })}</li>
          ))}
        </ul>
      )}
      {!open && (
        <button type="button" className={`${ui.secondary} min-h-14 text-lg`} onClick={() => setOpen(true)}>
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
          <button type="submit" className={big} disabled={busy}>
            {t(busy ? "auth.wait" : "jobs.fuel.save")}
          </button>
        </form>
      )}
    </Panel>
  );
}
