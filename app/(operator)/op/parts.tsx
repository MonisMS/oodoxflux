"use client";
import { MapPin, Tractor, CalendarClock } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { dateText, timeText } from "@/shared/dates";
import type { JobStage, JobSummary } from "@/shared/schemas/jobs";

const STAGE_LOOK: Record<JobStage, string> = {
  scheduled: "bg-canvas text-ink border-line",
  started: "bg-gold-50 text-gold-700 border-gold",
  finished: "bg-gold-50 text-gold-700 border-gold",
  agreed: "bg-brand-100 text-brand-800 border-brand-600",
  disputed: "bg-danger-50 text-danger border-danger",
};

/** Who, where, when and which machine. */
export function JobFacts({ job }: { job: JobSummary }) {
  const { t, i18n } = useTranslation();
  const hindi = i18n.language === "hi";
  const starts = new Date(job.startsAt);
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="flex items-center gap-2 text-xl font-bold text-brand-700"><CalendarClock size={22}/>
          {dateText(starts, i18n.language)}, {timeText(starts, i18n.language)}
        </p>
        <span className={`rounded-full border px-3 py-1 text-sm font-semibold ${STAGE_LOOK[job.stage]}`}>{t(`jobs.stage.${job.stage}`)}</span>
      </div>
      <p className="flex items-center gap-2 text-lg font-semibold"><Tractor size={20}/>{(hindi && job.serviceNameHi) || job.serviceName}</p>
      <p className="flex items-center gap-2 text-lg"><MapPin size={20}/>
        {job.farmerName}, {(hindi && job.villageNameHi) || job.villageName}
      </p>
      <p>
        {job.fieldLabel && `${t("jobs.field")}: ${job.fieldLabel} (${job.fieldAcres} ${t("jobs.acresUnit")}) · `}
        {t("jobs.machine")}: {job.machineCode}
      </p>
    </div>
  );
}

export function Field({ label, hint, error, ...input }: { label: string; hint?: string; error?: string } & ComponentProps<"input">) {
  return (
    <label className="grid gap-1.5 text-lg font-semibold">
      {label}
      {hint && <span className="text-base font-normal text-muted">{hint}</span>}
      <input autoComplete="off" {...input} className={`${ui.input} min-h-14 text-xl`} aria-invalid={Boolean(error)} />
      {error && <span className="text-base text-danger">{error}</span>}
    </label>
  );
}

/** Large buttons where one is chosen. */
export function Choice<V extends string>({ label, name, value, options, error, onChange }: {
  label: string; name: string; value: V | null; options: { value: V; label: string }[]; error?: string; onChange: (value: V) => void;
}) {
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1.5 text-lg font-semibold">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <label
            key={option.value}
            className="flex min-h-14 flex-1 cursor-pointer items-center justify-center rounded-xl border-2 border-line bg-surface px-4 text-center text-lg font-semibold has-checked:border-brand-600 has-checked:bg-brand-600 has-checked:text-white has-focus-visible:outline-3 has-focus-visible:outline-brand-600"
          >
            <input type="radio" name={name} className="sr-only" checked={value === option.value} onChange={() => onChange(option.value)} />
            {option.label}
          </label>
        ))}
      </div>
      {error && <span className="text-danger">{error}</span>}
    </fieldset>
  );
}

export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={`${ui.card} grid gap-4 p-4`}>
      <h2 className="flex items-center gap-2 text-xl font-bold text-brand-700"><CalendarClock size={22}/>{title}</h2>
      {children}
    </section>
  );
}

export const Problem = ({ text }: { text: string }) =>
  text ? (
    <p role="alert" className="rounded-xl bg-danger-50 p-3 text-lg text-danger">
      {text}
    </p>
  ) : null;

/** The message for a failed call, in the operator's language. */
export function useProblemText() {
  const { t } = useTranslation();
  return (error: unknown) => {
    if (!(error instanceof ApiError)) return t("api.SERVER_ERROR");
    return error.status === 0 && error.code !== "NOT_KEPT" ? t("errors.noConnection") : t(`api.${error.code}`, error.message);
  };
}
