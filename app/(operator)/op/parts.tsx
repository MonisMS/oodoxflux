"use client";
import { MapPin, Phone } from "lucide-react";
import { createContext, useContext, type ComponentProps, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Badge, Notice, type Tone } from "@/components/kit";
import { ApiError } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { dateText, timeText } from "@/shared/dates";
import type { JobStage, JobSummary } from "@/shared/schemas/jobs";

// Used in sunlight, with dirty hands: everything is larger than in the office. The "!" also beats the smaller Hindi and touch sizes.
/** The one next step. */
export const next = `${ui.primary} min-h-14! w-full py-2 text-lg! whitespace-normal!`;
/** Everything else that can be pressed. */
export const other = `${ui.secondary} min-h-[3.25rem]! py-2 text-[1.0625rem]! whitespace-normal!`;
export const back = "inline-flex min-h-11 items-center gap-2 justify-self-start text-[1.0625rem] font-medium text-muted hover:text-ink";

export const STAGE_TONE: Record<JobStage, Tone> = { scheduled: "neutral", started: "info", finished: "warn", agreed: "good", disputed: "bad" };

/** When, who, where and which machine. */
export function JobFacts({ job, as: Heading = "h2" }: { job: JobSummary; as?: "h1" | "h2" }) {
  const { t, i18n } = useTranslation();
  const hindi = i18n.language === "hi";
  const starts = new Date(job.startsAt);
  return (
    <div className="grid gap-3 text-[1.0625rem]">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="text-2xl font-semibold tracking-tight">
          {timeText(starts, i18n.language)} <span className="text-[1.0625rem] font-normal tracking-normal text-muted">{dateText(starts, i18n.language)}</span>
        </p>
        <span className="[&>span]:px-2.5 [&>span]:py-1 [&>span]:text-base!"><Badge tone={STAGE_TONE[job.stage]}>{t(`jobs.stage.${job.stage}`)}</Badge></span>
      </div>
      <div>
        <Heading className="text-xl!">{job.farmerName}, {(hindi && job.villageNameHi) || job.villageName}</Heading>
        <p>{(hindi && job.serviceNameHi) || job.serviceName}</p>
      </div>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
        {job.fieldLabel && <><dt className="text-muted">{t("jobs.field")}</dt><dd>{job.fieldLabel} ({job.fieldAcres} {t("jobs.acresUnit")})</dd></>}
        <dt className="text-muted">{t("jobs.machine")}</dt><dd>{[job.machineCode, job.pulls].filter(Boolean).join(" + ")}</dd>
        {(job.stage === "scheduled" || job.stage === "started") && job.endsAt > job.startsAt && <><dt className="text-muted">{t("jobs.until")}</dt><dd>{timeText(new Date(job.endsAt), i18n.language)}</dd></>}
      </dl>
    </div>
  );
}

/** The farmer's phone, and the way to their village in the phone's own map. */
export function Reach({ job }: { job: JobSummary }) {
  const { t } = useTranslation();
  return (
    <div className="grid auto-cols-fr grid-flow-col gap-2">
      <a href={`tel:+91${job.farmerPhone}`} className={`${other} px-2!`}><Phone aria-hidden className="size-5 shrink-0" /> {t("jobs.call")}</a>
      {job.latitude !== undefined && (
        <a href={`https://www.google.com/maps/dir/?api=1&destination=${job.latitude},${job.longitude}`} target="_blank" rel="noreferrer" className={`${other} px-2!`}><MapPin aria-hidden className="size-5 shrink-0" /> {t("jobs.way")}</a>
      )}
    </div>
  );
}

const Office = createContext<string | null>(null);
/** The office's number, for every operator screen. */
export const OfficePhone = Office.Provider;
/** Nothing shows when the office has not set its number. */
export function CallOffice() {
  const { t } = useTranslation();
  const phone = useContext(Office);
  return phone && <a href={`tel:${phone}`} className={`${other} lg:justify-self-start`}><Phone aria-hidden className="size-5" /> {t("jobs.callOffice")}</a>;
}

export function Field({ label, hint, error, ...input }: { label: string; hint?: string; error?: string } & ComponentProps<"input">) {
  return (
    <label className="grid gap-1.5 text-[1.0625rem] font-medium">
      {label}
      {hint && <span className="text-base font-normal text-muted">{hint}</span>}
      <input autoComplete="off" {...input} className={`${ui.input} min-h-14! text-xl!`} aria-invalid={Boolean(error)} />
      {error && <span role="alert" className="text-base text-danger">{error}</span>}
    </label>
  );
}

/** One large option, for a radio button inside it. */
export const option =
  "flex min-h-[3.25rem] cursor-pointer items-center rounded-lg border border-line-strong bg-surface px-4 py-2 text-[1.0625rem] font-medium has-checked:border-brand-600 has-checked:bg-brand-50 has-checked:font-semibold has-checked:text-brand-800 has-checked:ring-1 has-checked:ring-brand-600 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand-600";

/** Large buttons where one is chosen. */
export function Choice<V extends string>({ label, name, value, options, error, onChange }: {
  label: string; name: string; value: V | null; options: { value: V; label: string }[]; error?: string; onChange: (value: V) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-[1.0625rem] font-medium">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((each) => (
          <label key={each.value} className={`${option} flex-1 justify-center text-center`}>
            <input type="radio" name={name} className="sr-only" checked={value === each.value} onChange={() => onChange(each.value)} />
            {each.label}
          </label>
        ))}
      </div>
      {error && <span className="mt-1.5 block text-base text-danger">{error}</span>}
    </fieldset>
  );
}

/** One step of a job. A line and space part it from the step before. */
export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-4 border-t border-line pt-6 first:border-t-0 first:pt-0">
      <h2 className="text-xl">{title}</h2>
      {children}
    </section>
  );
}

/** The kit's notice, in letters that can be read outdoors. */
export const Note = (props: ComponentProps<typeof Notice>) => <div className="[&>div]:text-[1.0625rem]!"><Notice {...props} /></div>;

export const Problem = ({ text }: { text: string }) => (text ? <Note tone="bad" role="alert">{text}</Note> : null);

/** The message for a failed call, in the operator's language. */
export function useProblemText() {
  const { t } = useTranslation();
  return (error: unknown) => {
    if (!(error instanceof ApiError)) return t("api.SERVER_ERROR");
    return error.status === 0 && error.code !== "NOT_KEPT" ? t("errors.noConnection") : t(`api.${error.code}`, error.message);
  };
}
