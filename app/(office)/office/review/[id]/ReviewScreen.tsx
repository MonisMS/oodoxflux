"use client";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { JobPhotos } from "@/components/JobPhotos";
import { When } from "@/components/When";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { rupees, workAmount } from "@/shared/money";
import type { ReviewJob, ReviewStep } from "@/shared/schemas/review";
import { useName } from "../../board/parts";
import { Problem, useErrorText, useKhataAction } from "../../khata/parts";

const STATE_LOOK = { disputed: "bg-danger-50 text-danger", waiting: "bg-gold-50 text-gold-700", agreed: "bg-brand-100 text-brand-800" };

/** One finished job with all its proof, and what the office can do about it. */
export function ReviewScreen({ id }: { id: number }) {
  const { t } = useTranslation();
  const name = useName();
  const errorText = useErrorText();
  const review = useQuery({ queryKey: ["khata", "review", id], queryFn: () => call<ReviewJob>(`/api/review/${id}`), refetchInterval: 10_000 });
  const data = review.data;
  return (
    <div className="grid gap-5">
      <Link href="/office/review" className="inline-flex min-h-11 items-center gap-2 justify-self-start font-semibold text-brand-700">
        <ArrowLeft aria-hidden className="size-5" /> {t("review.back")}
      </Link>
      {review.isPending && <p>{t("jobs.loading")}</p>}
      <Problem text={review.isError ? errorText(review.error) : undefined} />
      {data && (
        <>
          <header className={`${ui.card} p-4 sm:p-6`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <h1 className="text-2xl font-bold">{data.farmerName}</h1>
              <span className={`rounded-lg px-3 py-1 font-semibold ${STATE_LOOK[data.state]}`}>{t(`review.state.${data.state}`)}</span>
            </div>
            <p className="text-muted">{name(data.villageName, data.villageNameHi)} · <Phone number={data.farmerPhone} /></p>
            <p className="mt-2">{[name(data.serviceName, data.serviceNameHi), data.fieldLabel, data.machineCode].filter(Boolean).join(", ")} · <When at={data.doneAt} /></p>
            <p className="text-sm text-muted">{t("board.operators")}: {data.operatorName}, <Phone number={data.operatorPhone} /></p>
            {data.state === "disputed" && (
              <p className="mt-4 rounded-xl bg-danger-50 p-3 font-medium text-danger">{t(`review.about.${data.about ?? "other"}`)}{data.note && `: ${data.note}`}</p>
            )}
          </header>
          <div className="grid items-start gap-5 lg:grid-cols-2">
            <Proof data={data} />
            <div className="grid gap-5">
              {data.state === "agreed" ? <Agreed data={data} /> : (
                <>
                  {data.state === "waiting" && <AskFarmer data={data} />}
                  <SettleForm key={[data.state, data.job.acres, data.job.hourMeterEnd, data.job.stuckMinutes, data.job.stuckReason, data.job.stuckEngineOn].join()} data={data} />
                </>
              )}
              <History steps={data.history} />
            </div>
          </div>
        </>
      )}
    </div>
  );
}

const Phone = ({ number }: { number: string }) => <a className="underline" href={`tel:${number}`}>{number}</a>;
const Card = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className={`${ui.card} grid gap-4 p-4 sm:p-6`}>
    <h2 className="text-lg font-bold">{title}</h2>
    {children}
  </section>
);
const Labelled = ({ label, error, children }: { label: string; error?: string | undefined; children: ReactNode }) => (
  <label className="grid content-start gap-1.5 text-sm font-medium">{label}{children}{error && <span className="font-normal text-danger">{error}</span>}</label>
);
const recordOf = ({ job, unit, rate, minimumCharge }: ReviewJob) => ({
  unit, rate, minimumCharge, meterStart: job.hourMeterStart!, meterEnd: job.hourMeterEnd!, acres: job.acres ?? "0", stuckMinutes: job.stuckMinutes ?? 0, stuckEngineOn: job.stuckEngineOn ?? true,
});

function Proof({ data }: { data: ReviewJob }) {
  const { t } = useTranslation();
  const { job } = data;
  const cost = workAmount(recordOf(data));
  const hours = (Math.round(Number(job.hourMeterEnd) * 10) - Math.round(Number(job.hourMeterStart) * 10)) / 10;
  const facts: [string, ReactNode][] = [
    [t("jobs.farmer.acres"), job.acres],
    ...(data.unit === "acre" ? [[t("review.booked"), data.acresBooked] as [string, ReactNode]] : []),
    [t("review.fieldSize"), job.fieldAcres],
    [t("jobs.farmer.meter"), `${job.hourMeterStart} → ${job.hourMeterEnd}`],
    [t("jobs.farmer.hours"), hours],
    [t("jobs.farmer.stuck"), job.stuckMinutes ? `${t("jobs.farmer.minutes", { n: job.stuckMinutes })}, ${job.stuckReason} (${t(job.stuckEngineOn ? "review.engineOn" : "review.engineOff")})` : t("jobs.finish.no")],
    [t("review.amount"), `${cost.quantity} ${t(`khata.unit.${data.unit}`)} × ${rupees(data.rate)}${cost.minimumAdjustment > 0 ? ` + ${rupees(cost.minimumAdjustment)} (${t("review.minimum")})` : ""} = ${rupees(cost.amount)}`],
  ];
  return (
    <Card title={t("review.proof")}>
      <dl className="grid gap-2">
        {facts.map(([label, value]) => (
          <div key={label} className="flex flex-wrap justify-between gap-x-4 border-b border-line pb-2"><dt className="text-muted">{label}</dt><dd className="font-semibold">{value ?? "–"}</dd></div>
        ))}
      </dl>
      {data.parts.length > 1 && (
        <div className="rounded-xl bg-canvas p-3 text-sm">
          <p className="font-semibold">{t("review.parts", { acres: data.acresDone })}</p>
          <ul>
            {data.parts.map((part) => (
              <li key={part.id}>
                {part.state === "working" || part.id === data.id ? partText(part, t) : <Link className="underline" href={`/office/review/${part.id}`}>{partText(part, t)}</Link>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {data.acresWarning && <p className="rounded-xl bg-gold-50 p-3 text-sm font-medium text-gold-700">{t("khata.jobs.acres", { done: data.acresDone, booked: data.acresBooked })}</p>}
      {job.photos.length > 0 ? <JobPhotos photos={job.photos} /> : <p className="rounded-xl bg-gold-50 p-3 text-sm font-medium text-gold-700">{t("review.noPhoto", { name: data.operatorName })}</p>}
    </Card>
  );
}
const partText = (part: ReviewJob["parts"][number], t: (key: string) => string) =>
  [part.machineCode, part.acres && `${part.acres} ${t("jobs.acresUnit")}`, t(`review.state.${part.state}`)].filter(Boolean).join(" · ");

/** The record as it should be. Nothing changed means the operator was right. */
function SettleForm({ data }: { data: ReviewJob }) {
  const { t } = useTranslation();
  const { busy, problem, run, errorOf } = useKhataAction();
  const { job } = data;
  const [acres, setAcres] = useState(job.acres ?? "");
  const [meterEnd, setMeterEnd] = useState(job.hourMeterEnd ?? "");
  const [stuck, setStuck] = useState(String(job.stuckMinutes ?? 0));
  const [stuckReason, setStuckReason] = useState(job.stuckReason ?? "");
  const [engineOn, setEngineOn] = useState(job.stuckMinutes ? job.stuckEngineOn : null);
  const [reason, setReason] = useState("");
  const minutes = Number(stuck) || 0;
  const changed = Number(acres) !== Number(job.acres) || Number(meterEnd) !== Number(job.hourMeterEnd) || minutes !== (job.stuckMinutes ?? 0)
    || (minutes > 0 && (stuckReason.trim() !== (job.stuckReason ?? "") || engineOn !== job.stuckEngineOn));
  const validAcres = /^\d{1,7}(\.\d{1,2})?$/.test(acres.trim());
  const validMeter = /^\d{1,7}(\.\d)?$/.test(meterEnd.trim());
  const validPreview = validAcres && validMeter && Number.isFinite(minutes) && minutes >= 0;
  const before = workAmount(recordOf(data)).amount;
  const after = validPreview ? workAmount({ ...recordOf(data), meterEnd, acres, stuckMinutes: minutes, stuckEngineOn: engineOn ?? true }).amount : NaN;
  const disputed = data.state === "disputed";
  function save(event: FormEvent) {
    event.preventDefault();
    const body = {
      acres, hourMeterEnd: meterEnd, stuckMinutes: stuck.trim() === "" ? 0 : stuck, reason,
      ...(minutes > 0 && { stuckReason, ...(engineOn !== null && { stuckEngineOn: engineOn }) }),
    };
    void run(() => call(`/api/review/${data.id}/settle`, { body }));
  }
  return (
    <Card title={t(disputed ? "review.settleTitle" : "review.correctTitle")}>
      <form className="grid gap-4" noValidate onSubmit={save}>
        <p className="text-sm text-muted">{t(disputed ? "review.settleHelp" : "review.correctHelp")}</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Labelled label={t("jobs.finish.acres")} error={errorOf("acres")}>
            <input name="acres" inputMode="decimal" autoComplete="off" className={ui.input} aria-invalid={!!errorOf("acres")} value={acres} onChange={(event) => setAcres(event.target.value)} />
          </Labelled>
          <Labelled label={t("jobs.finish.meter")} error={errorOf("hourMeterEnd")}>
            <input name="hourMeterEnd" inputMode="decimal" autoComplete="off" className={ui.input} aria-invalid={!!errorOf("hourMeterEnd")} value={meterEnd} onChange={(event) => setMeterEnd(event.target.value)} />
          </Labelled>
          <Labelled label={t("review.stuckMinutes")} error={errorOf("stuckMinutes")}>
            <input name="stuckMinutes" inputMode="numeric" autoComplete="off" className={ui.input} aria-invalid={!!errorOf("stuckMinutes")} value={stuck} onChange={(event) => setStuck(event.target.value)} />
          </Labelled>
        </div>
        {minutes > 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Labelled label={t("jobs.finish.reason")} error={errorOf("stuckReason")}>
              <input name="stuckReason" autoComplete="off" maxLength={300} className={ui.input} aria-invalid={!!errorOf("stuckReason")} value={stuckReason} onChange={(event) => setStuckReason(event.target.value)} />
            </Labelled>
            <Labelled label={t("jobs.finish.engine")} error={errorOf("stuckEngineOn")}>
              <select name="stuckEngineOn" className={ui.input} aria-invalid={!!errorOf("stuckEngineOn")} value={engineOn === null ? "" : String(engineOn)} onChange={(event) => setEngineOn(event.target.value === "" ? null : event.target.value === "true")}>
                <option value="">{t("review.choose")}</option>
                <option value="true">{t("jobs.finish.on")}</option>
                <option value="false">{t("jobs.finish.off")}</option>
              </select>
            </Labelled>
          </div>
        )}
        {changed && validPreview && Number.isFinite(after) && (
          <p role="status" className="rounded-xl bg-brand-50 p-3 font-medium">{before === after ? t("review.sameAmount", { amount: rupees(before) }) : t("review.newAmount", { before: rupees(before), after: rupees(after) })}</p>
        )}
        <Labelled label={t(changed || !disputed ? "review.whyChange" : "review.whyKeep")} error={errorOf("reason")}>
          <input name="reason" autoComplete="off" maxLength={300} className={ui.input} aria-invalid={!!errorOf("reason")} value={reason} onChange={(event) => setReason(event.target.value)} />
        </Labelled>
        <Problem text={problem} />
        <button type="submit" className={`${disputed ? ui.primary : ui.secondary} min-h-12 justify-self-start`} disabled={busy || (!disputed && !changed)}>
          {t(busy ? "auth.wait" : changed || !disputed ? "review.saveChange" : "review.saveKeep")}
        </button>
      </form>
    </Card>
  );
}

function AskFarmer({ data }: { data: ReviewJob }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <Card title={t("review.askTitle")}>
      <p>{t("review.askHelp", { name: data.operatorName })}</p>
      {data.job.photos.length === 0 ? <p className="text-sm font-medium text-gold-700">{t("review.photoFirst")}</p> : !open ? (
        <button type="button" className={`${ui.secondary} min-h-12 justify-self-start`} onClick={() => setOpen(true)}>{t("review.agreeOpen")}</button>
      ) : (
        <Reason help={t("review.agreeHelp", { name: data.farmerName })} label={t("review.whyAgree")} button={t("review.agreeSave")} path={`/api/review/${data.id}/agree`} onClose={() => setOpen(false)} />
      )}
    </Card>
  );
}

function Agreed({ data }: { data: ReviewJob }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const { agreedBy, agreedAt } = data.job;
  return (
    <Card title={t("review.state.agreed")}>
      <p className={`rounded-xl p-3 font-medium ${agreedBy ? "bg-gold-50 text-gold-700" : "bg-brand-100 text-brand-800"}`}>
        {agreedBy ? t("review.byOffice", agreedBy) : t("review.byFarmer")} <span className="block text-sm font-normal">{agreedAt && <When at={agreedAt} />}</span>
      </p>
      <Link href={`/office/khata/${data.farmerId}`} className={`${ui.primary} justify-self-start`}>{t(data.invoiceId ? "review.seeBill" : "review.toBill")}</Link>
      {data.invoiceId ? <p className="text-sm text-muted">{t("review.billFirst")}</p> : !open ? (
        <button type="button" className={`${ui.secondary} min-h-12 justify-self-start`} onClick={() => setOpen(true)}>{t("review.reopen")}</button>
      ) : (
        <Reason help={t("review.reopenHelp")} label={t("review.whyReopen")} button={t("review.reopenSave")} path={`/api/review/${data.id}/reopen`} onClose={() => setOpen(false)} />
      )}
    </Card>
  );
}

function Reason({ help, label, button, path, onClose }: { help: string; label: string; button: string; path: string; onClose: () => void }) {
  const { t } = useTranslation();
  const { busy, problem, run, errorOf } = useKhataAction();
  return (
    <form
      className="grid gap-3 rounded-xl bg-canvas p-3" noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const reason = String(new FormData(event.currentTarget).get("why"));
        void run(() => call(path, { body: { reason } }));
      }}
    >
      <p className="text-sm">{help}</p>
      <Labelled label={label} error={errorOf("reason")}><input name="why" autoComplete="off" maxLength={300} className={ui.input} aria-invalid={!!errorOf("reason")} /></Labelled>
      <Problem text={problem} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={ui.primary} disabled={busy}>{busy ? t("auth.wait") : button}</button>
        <button type="button" className={`${ui.secondary} min-h-12`} disabled={busy} onClick={onClose}>{t("jobs.farmer.cancel")}</button>
      </div>
    </form>
  );
}

function History({ steps }: { steps: ReviewStep[] }) {
  const { t } = useTranslation();
  if (steps.length === 0) return null;
  const value = (what: string, text: string) => (what === "stuckEngineOn" ? t(text === "true" ? "review.engineOn" : "review.engineOff") : text || "–");
  return (
    <Card title={t("review.history")}>
      <ul className="divide-y divide-line">
        {steps.map((step) => (
          <li key={step.id} className="py-3">
            <p className="font-semibold">{t(`review.step.${step.action}`)}</p>
            {step.changes.map((change) => <p key={change.what}>{t(`review.what.${change.what}`)}: {value(change.what, change.from)} → <strong>{value(change.what, change.to)}</strong></p>)}
            {step.action === "settled" && step.changes.length === 0 && <p>{t("review.kept")}</p>}
            {step.reason && <p className="text-muted">{step.reason}</p>}
            <p className="text-sm text-muted">{step.by} · <When at={step.at} /></p>
          </li>
        ))}
      </ul>
    </Card>
  );
}
