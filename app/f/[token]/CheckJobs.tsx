"use client";
import { ClipboardCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { CallOffice } from "@/components/CallOffice";
import { JobPhotos } from "@/components/JobPhotos";
import { Notice } from "@/components/kit";
import { When } from "@/components/When";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { formatMoney } from "@/shared/format";
import { DISPUTE_ABOUT, jobDisputeSchema, type JobDispute } from "@/shared/schemas/jobs";
import type { FarmerJob, PortalBooking } from "@/shared/schemas/portal";

/** Finished work waiting for the farmer's yes or no. The bill comes only after a yes, or after the office has checked. */
export function CheckJobs({ token, jobs, bookings }: { token: string; jobs: FarmerJob[]; bookings: PortalBooking[] }) {
  const { t } = useTranslation();
  // Kept here, because the job leaves the list once it is answered.
  const [thanks, setThanks] = useState(false);
  return (
    <>
      {thanks && <Notice tone="good" role="status">{t("check.thanks")}</Notice>}
      {jobs.map((job) => <CheckJob key={`${job.id}-${job.disputed}`} token={token} job={job} booking={bookings.find(({ id }) => id === job.id)} onYes={() => setThanks(true)} />)}
    </>
  );
}

function CheckJob({ token, job, booking, onYes }: { token: string; job: FarmerJob; booking?: PortalBooking; onYes: () => void }) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const [wrong, setWrong] = useState(false);
  const [about, setAbout] = useState<JobDispute["about"] | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  // Meters have one decimal, so count in tenths.
  const hours = (Math.round(Number(job.hourMeterEnd) * 10) - Math.round(Number(job.hourMeterStart) * 10)) / 10;

  async function answer(dispute?: JobDispute) {
    setBusy(true);
    setProblem("");
    try {
      await call(`/api/f/${token}/jobs/${job.id}/answer`, { body: dispute ? { agree: false, dispute } : { agree: true } });
      if (!dispute) onYes();
      router.refresh();
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      setProblem(error.status === 0 ? t("errors.noConnection") : t(`api.${error.code}`, error.message));
      // Someone else may have answered already, on the operator's phone or in the office.
      if (error.status === 409) router.refresh();
    } finally {
      setBusy(false);
    }
  }
  function sendWrong(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const note = String(new FormData(event.currentTarget).get("note")).trim();
    const checked = jobDisputeSchema.safeParse({ about: about ?? undefined, ...(note ? { note } : {}) });
    if (checked.success) void answer(checked.data);
    else setProblem(t(checked.error.issues[0]!.message));
  }
  return (
    <section className={`${ui.card} space-y-4 border-gold! p-4 text-base sm:p-5`}>
      <header>
        <h2 className="flex items-center gap-2"><ClipboardCheck aria-hidden size={20} className="shrink-0" /> {t(job.disputed ? "check.checking" : "check.title")}</h2>
        <p className="mt-1 text-muted">{[(i18n.language === "hi" && job.serviceNameHi) || job.serviceName, job.fieldLabel, job.machineCode].filter(Boolean).join(", ")} · <When at={job.startsAt} /></p>
      </header>
      <dl className="grid grid-cols-2 gap-3">
        <div><dt className="text-sm text-muted">{t("jobs.farmer.acres")}</dt><dd className="text-2xl font-semibold">{job.acres}</dd></div>
        <div><dt className="text-sm text-muted">{t("jobs.farmer.hours")}</dt><dd className="text-2xl font-semibold">{hours}</dd></div>
        <div><dt className="text-sm text-muted">{t("jobs.farmer.meter")}</dt><dd className="font-semibold">{job.hourMeterStart} → {job.hourMeterEnd}</dd></div>
        {booking && (
          <div>
            <dt className="text-sm text-muted">{t("portal.rate")}</dt>
            <dd className="font-semibold">{formatMoney(booking.quotedRate)}/{t(`portal.units.${booking.billingUnit}`)}</dd>
            {booking.minimumCharge && <dd className="text-sm text-muted">{t("portal.minimumCharge", { amount: formatMoney(booking.minimumCharge) })}</dd>}
          </div>
        )}
        {job.stuckMinutes > 0 && <div className="col-span-2"><dt className="text-sm text-muted">{t("jobs.farmer.stuck")}</dt><dd className="text-lg font-semibold">{t("jobs.farmer.minutes", { n: job.stuckMinutes })} · {job.stuckReason}</dd></div>}
      </dl>
      <div className="live-only"><JobPhotos photos={job.photos} /></div>
      {job.settled && !job.disputed && <Notice tone="warn">{t(job.settled.changed ? "review.toldChanged" : "review.toldKept", { reason: job.settled.reason })}</Notice>}
      {problem && <Notice tone="bad" role="alert">{problem}</Notice>}
      {job.disputed ? (
        <div className="grid gap-3"><Notice tone="warn">{t("check.office")}</Notice><CallOffice /></div>
      ) : wrong ? (
        <form onSubmit={sendWrong} noValidate className="space-y-3">
          <fieldset>
            <legend className="font-semibold">{t("jobs.farmer.what")}</legend>
            <div className="mt-2 grid gap-2">
              {DISPUTE_ABOUT.map((value) => (
                <label key={value} className="flex min-h-12 items-center gap-3 rounded-lg border border-line px-3 has-checked:border-brand-600 has-checked:bg-brand-50">
                  <input type="radio" name="about" className="size-5" checked={about === value} onChange={() => setAbout(value)} />
                  {t({ acres: "jobs.farmer.acresWrong", stuck_time: "jobs.farmer.stuckWrong", other: "jobs.farmer.other" }[value])}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="block font-medium">{t("jobs.farmer.note")}<input name="note" maxLength={300} autoComplete="off" className={`${ui.input} mt-1`} /></label>
          <button type="submit" className={`${ui.primary} w-full min-h-13! text-[1.0625rem]!`} disabled={busy}>{t(busy ? "auth.wait" : "jobs.farmer.send")}</button>
          <button type="button" className={`${ui.secondary} w-full min-h-13! text-[1.0625rem]!`} disabled={busy} onClick={() => { setWrong(false); setProblem(""); }}>{t("jobs.farmer.cancel")}</button>
        </form>
      ) : (
        <>
          <p className="saved-only font-medium">{t("saved.answer")}</p>
        <div className="live-only space-y-3">
          <p className="text-[1.0625rem] font-semibold">{t("check.question")}</p>
          <button type="button" className={`${ui.primary} w-full min-h-13! text-[1.0625rem]!`} disabled={busy} onClick={() => void answer()}>{t(busy ? "auth.wait" : "jobs.farmer.agree")}</button>
          <button type="button" className={`${ui.secondary} w-full min-h-13! text-[1.0625rem]! text-danger!`} disabled={busy} onClick={() => setWrong(true)}>{t("jobs.farmer.disagree")}</button>
        </div>
        </>
      )}
    </section>
  );
}
