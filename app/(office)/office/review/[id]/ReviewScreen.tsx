"use client";
import { useQuery } from "@tanstack/react-query";
import { Camera } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Field } from "@/components/Field";
import { JobPhotos } from "@/components/JobPhotos";
import { Badge, Empty, Notice, PageHeader, Section, Sheet, Stats, type Tone } from "@/components/kit";
import { When } from "@/components/When";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { rupees, workAmount } from "@/shared/money";
import type { ReviewJob, ReviewStep } from "@/shared/schemas/review";
import { useName } from "../../board/parts";
import { Problem, useErrorText, useKhataAction } from "../../khata/parts";

const STATE_TONE: Record<ReviewJob["state"], Tone> = { disputed: "bad", waiting: "warn", agreed: "good" };

/** One finished job with all its proof, and what the office can do about it. */
export function ReviewScreen({ id }: { id: number }) {
  const { t } = useTranslation();
  const name = useName();
  const errorText = useErrorText();
  const review = useQuery({ queryKey: ["khata", "review", id], queryFn: () => call<ReviewJob>(`/api/review/${id}`), refetchInterval: 10_000 });
  const data = review.data;
  return (
    <div className="grid gap-8">
      <PageHeader
        back={{ href: "/office/review", label: t("review.back") }}
        title={data ? <span className="flex flex-wrap items-center gap-x-3 gap-y-1">{data.farmerName} <Badge tone={STATE_TONE[data.state]}>{t(`review.state.${data.state}`)}</Badge></span> : t("menu.review")}
        note={data && (
          <>
            <span className="block">{name(data.villageName, data.villageNameHi)} · <Phone number={data.farmerPhone} /></span>
            <span className="mt-2 block text-ink">{[name(data.serviceName, data.serviceNameHi), data.fieldLabel, data.machineCode].filter(Boolean).join(", ")} · <When at={data.doneAt} /></span>
            <span className="block">{t("board.operators")}: {data.operatorName}, <Phone number={data.operatorPhone} /></span>
          </>
        )}
      />
      {review.isPending && <p className="text-muted">{t("jobs.loading")}</p>}
      <Problem text={review.isError ? errorText(review.error) : undefined} />
      {data && (
        <>
          {data.state === "disputed" && <Notice tone="bad"><p className="font-medium">{t(`review.about.${data.about ?? "other"}`)}{data.note && `: ${data.note}`}</p></Notice>}
          <Facts data={data} />
          {/* On a phone: photos, what to do, then what happened. The second row takes the height left beside the form. */}
          <div className="grid items-start gap-x-10 gap-y-8 xl:grid-cols-[minmax(0,1fr)_25rem] xl:grid-rows-[auto_1fr]">
            <Proof data={data} />
            <div className="grid gap-8 xl:col-start-2 xl:row-span-2 xl:row-start-1">
              {data.state === "agreed" ? <Agreed data={data} /> : (
                <>
                  {data.state === "waiting" && <AskFarmer data={data} />}
                  <SettleForm key={[data.state, data.job.acres, data.job.hourMeterEnd, data.job.stuckMinutes, data.job.stuckReason, data.job.stuckEngineOn].join()} data={data} />
                </>
              )}
            </div>
            <History steps={data.history} />
          </div>
        </>
      )}
    </div>
  );
}

const Phone = ({ number }: { number: string }) => <a className="font-medium text-brand-700 hover:underline" href={`tel:${number}`}>{number}</a>;
const recordOf = ({ job, unit, rate, minimumCharge }: ReviewJob) => ({
  unit, rate, minimumCharge, meterStart: job.hourMeterStart!, meterEnd: job.hourMeterEnd!, acres: job.acres ?? "0", stuckMinutes: job.stuckMinutes ?? 0, stuckEngineOn: job.stuckEngineOn ?? true,
});

/** What was booked against what was done, and what it costs. */
function Facts({ data }: { data: ReviewJob }) {
  const { t } = useTranslation();
  const { job } = data;
  const cost = workAmount(recordOf(data));
  const hours = (Math.round(Number(job.hourMeterEnd) * 10) - Math.round(Number(job.hourMeterStart) * 10)) / 10;
  return (
    <Section title={t("review.proof")}>
      <Stats
        items={[
          {
            label: t("jobs.farmer.acres"), value: job.acres ?? "–", tone: data.acresWarning ? "warn" : "neutral",
            note: <>{data.acresWarning ? <span className="block text-gold-700">{t("khata.jobs.acres", { done: data.acresDone, booked: data.acresBooked })}</span> : data.unit === "acre" && <span className="block">{t("review.booked")}: {data.acresBooked ?? "–"}</span>}<span className="block">{t("review.fieldSize")}: {job.fieldAcres ?? "–"}</span></>,
          },
          { label: t("jobs.farmer.hours"), value: hours, note: <>{t("jobs.farmer.meter")}: {job.hourMeterStart} → {job.hourMeterEnd}</> },
          {
            label: t("jobs.farmer.stuck"), value: job.stuckMinutes ? t("jobs.farmer.minutes", { n: job.stuckMinutes }) : t("jobs.finish.no"),
            note: job.stuckMinutes ? `${job.stuckReason} (${t(job.stuckEngineOn ? "review.engineOn" : "review.engineOff")})` : undefined,
          },
          { label: t("review.amount"), value: rupees(cost.amount), note: `${cost.quantity} ${t(`khata.unit.${data.unit}`)} × ${rupees(data.rate)}${cost.minimumAdjustment > 0 ? ` + ${rupees(cost.minimumAdjustment)} (${t("review.minimum")})` : ""}` },
        ]}
      />
    </Section>
  );
}

function Proof({ data }: { data: ReviewJob }) {
  const { t } = useTranslation();
  const { photos } = data.job;
  return (
    <div className="grid gap-8 xl:col-start-1">
      <Section title={t("review.photos")}>
        {photos.length > 0 ? <JobPhotos photos={photos} /> : <Empty icon={Camera}>{t("review.noPhoto", { name: data.operatorName })}</Empty>}
      </Section>
      {data.parts.length > 1 && (
        <Section title={t("review.parts", { acres: data.acresDone })}>
          <ul className="divide-y divide-line border-y border-line">
            {data.parts.map((part) => (
              <li key={part.id} className="py-2.5">
                {part.state === "working" || part.id === data.id ? partText(part, t) : <Link className="font-medium text-brand-700 hover:underline" href={`/office/review/${part.id}`}>{partText(part, t)}</Link>}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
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
    <Section title={t(disputed ? "review.settleTitle" : "review.correctTitle")} note={t(disputed ? "review.settleHelp" : "review.correctHelp")}>
      <form className="grid max-w-xl gap-4" noValidate onSubmit={save}>
        <div className="grid items-end gap-3 sm:grid-cols-3">
          <Field label={t("jobs.finish.acres")} error={errorOf("acres")}>
            <input name="acres" inputMode="decimal" autoComplete="off" className={ui.input} aria-invalid={!!errorOf("acres")} value={acres} onChange={(event) => setAcres(event.target.value)} />
          </Field>
          <Field label={t("jobs.finish.meter")} error={errorOf("hourMeterEnd")}>
            <input name="hourMeterEnd" inputMode="decimal" autoComplete="off" className={ui.input} aria-invalid={!!errorOf("hourMeterEnd")} value={meterEnd} onChange={(event) => setMeterEnd(event.target.value)} />
          </Field>
          <Field label={t("review.stuckMinutes")} error={errorOf("stuckMinutes")}>
            <input name="stuckMinutes" inputMode="numeric" autoComplete="off" className={ui.input} aria-invalid={!!errorOf("stuckMinutes")} value={stuck} onChange={(event) => setStuck(event.target.value)} />
          </Field>
        </div>
        {minutes > 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("jobs.finish.reason")} error={errorOf("stuckReason")}>
              <input name="stuckReason" autoComplete="off" maxLength={300} className={ui.input} aria-invalid={!!errorOf("stuckReason")} value={stuckReason} onChange={(event) => setStuckReason(event.target.value)} />
            </Field>
            <Field label={t("jobs.finish.engine")} error={errorOf("stuckEngineOn")}>
              <select name="stuckEngineOn" className={ui.input} aria-invalid={!!errorOf("stuckEngineOn")} value={engineOn === null ? "" : String(engineOn)} onChange={(event) => setEngineOn(event.target.value === "" ? null : event.target.value === "true")}>
                <option value="">{t("review.choose")}</option>
                <option value="true">{t("jobs.finish.on")}</option>
                <option value="false">{t("jobs.finish.off")}</option>
              </select>
            </Field>
          </div>
        )}
        {changed && Number.isFinite(after) && (
          <Notice role="status">{before === after ? t("review.sameAmount", { amount: rupees(before) }) : t("review.newAmount", { before: rupees(before), after: rupees(after) })}</Notice>
        )}
        <Field label={t(changed || !disputed ? "review.whyChange" : "review.whyKeep")} error={errorOf("reason")}>
          <input name="reason" autoComplete="off" maxLength={300} className={ui.input} aria-invalid={!!errorOf("reason")} value={reason} onChange={(event) => setReason(event.target.value)} />
        </Field>
        <Problem text={problem} />
        <button type="submit" className={`${disputed ? ui.primary : ui.secondary} justify-self-start`} disabled={busy || (!disputed && !changed)}>
          {busy ? t("auth.wait") : !changed && disputed ? t("review.saveKeep", { amount: rupees(before) }) : changed && Number.isFinite(after) ? t("review.saveChangeAmount", { amount: rupees(after) }) : t("review.saveChange")}
        </button>
      </form>
    </Section>
  );
}

function AskFarmer({ data }: { data: ReviewJob }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <Section title={t("review.askTitle")} note={t("review.askHelp", { name: data.operatorName })}>
      {data.job.photos.length === 0 ? <p className="text-sm font-medium text-gold-700">{t("review.photoFirst")}</p> : (
        <button type="button" className={ui.secondary} aria-haspopup="dialog" onClick={() => setOpen(true)}>{t("review.agreeOpen")}</button>
      )}
      <Sheet title={t("review.agreeOpen")} note={t("review.agreeHelp", { name: data.farmerName })} open={open} onClose={() => setOpen(false)}>
        <Reason label={t("review.whyAgree")} button={t("review.agreeSave", { amount: rupees(workAmount(recordOf(data)).amount) })} path={`/api/review/${data.id}/agree`} onClose={() => setOpen(false)} />
      </Sheet>
    </Section>
  );
}

function Agreed({ data }: { data: ReviewJob }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const { agreedBy, agreedAt } = data.job;
  return (
    <Section title={t("review.state.agreed")}>
      <div className="grid gap-4">
        <Notice tone={agreedBy ? "warn" : "good"}>
          <p>{agreedBy ? t("review.byOffice", agreedBy) : t("review.byFarmer")} {agreedAt && <span className="block"><When at={agreedAt} /></span>}</p>
        </Notice>
        <div className="flex flex-wrap gap-2">
          <Link href={`/office/khata/${data.farmerId}`} className={ui.primary}>{t(data.invoiceId ? "review.seeBill" : "review.toBill")}</Link>
          {!data.invoiceId && <button type="button" className={ui.secondary} aria-haspopup="dialog" onClick={() => setOpen(true)}>{t("review.reopen")}</button>}
        </div>
        {data.invoiceId && <p className="text-sm text-muted">{t("review.billFirst")}</p>}
      </div>
      <Sheet title={t("review.reopen")} note={t("review.reopenHelp")} open={open} onClose={() => setOpen(false)}>
        <Reason label={t("review.whyReopen")} button={t("review.reopenSave")} path={`/api/review/${data.id}/reopen`} onClose={() => setOpen(false)} />
      </Sheet>
    </Section>
  );
}

function Reason({ label, button, path, onClose }: { label: string; button: string; path: string; onClose: () => void }) {
  const { t } = useTranslation();
  const { busy, problem, run, errorOf } = useKhataAction();
  return (
    <form
      className="grid gap-5" noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const reason = String(new FormData(event.currentTarget).get("why"));
        void run(() => call(path, { body: { reason } }));
      }}
    >
      <Field label={label} error={errorOf("reason")}><input name="why" autoComplete="off" maxLength={300} className={ui.input} aria-invalid={!!errorOf("reason")} /></Field>
      <Problem text={problem} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={ui.primary} disabled={busy}>{busy ? t("auth.wait") : button}</button>
        <button type="button" className={ui.secondary} disabled={busy} onClick={onClose}>{t("jobs.farmer.cancel")}</button>
      </div>
    </form>
  );
}

function History({ steps }: { steps: ReviewStep[] }) {
  const { t } = useTranslation();
  if (steps.length === 0) return null;
  const value = (what: string, text: string) => (what === "stuckEngineOn" ? t(text === "true" ? "review.engineOn" : "review.engineOff") : text || "–");
  return (
    <Section title={t("review.history")} className="xl:col-start-1">
      <ul className="divide-y divide-line border-y border-line">
        {steps.map((step) => (
          <li key={step.id} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-3">
            <div>
              <p className="font-medium">{t(`review.step.${step.action}`)}</p>
              {step.changes.map((change) => <p key={change.what}>{t(`review.what.${change.what}`)}: {value(change.what, change.from)} → <strong className="font-semibold">{value(change.what, change.to)}</strong></p>)}
              {step.action === "settled" && step.changes.length === 0 && <p>{t("review.kept")}</p>}
              {step.reason && <p className="text-muted">{step.reason}</p>}
            </div>
            <p className="text-sm text-muted">{step.by} · <When at={step.at} /></p>
          </li>
        ))}
      </ul>
    </Section>
  );
}
