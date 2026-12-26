"use client";
import Link from "next/link";
import { useState, type ComponentProps, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { When } from "@/components/When";
import { ApiError } from "@/lib/api-client";
import { perform } from "@/lib/offline/store";
import { ui } from "@/lib/ui";
import { stopJobSchema, type Job, type StopJobResult } from "@/shared/schemas/jobs";

export type StopTarget = NonNullable<Job["stop"]> & { bookingId: number; farmerName: string; field: string; meterStart: number };

/** Without signal the report is saved on the phone. The other machine can only be found once it arrives. */
export function StopJobForm({ job }: { job: StopTarget }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [wrong, setWrong] = useState<string[]>([]);
  const [result, setResult] = useState<StopJobResult | "on phone" | null>(null);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    // An empty box is a mistake, not a 0.
    const checked = stopJobSchema.safeParse(Object.fromEntries(Object.entries(values).filter(([, value]) => value !== "")));
    setProblem("");
    setWrong(checked.success ? [] : checked.error.issues.map((issue) => String(issue.path[0])));
    if (!checked.success) return;
    setBusy(true);
    try {
      setResult(((await perform({ job: { id: job.bookingId, farmerName: job.farmerName }, action: "breakdown", body: checked.data })) as StopJobResult | null) ?? "on phone");
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      setWrong(Object.keys(error.fields));
      setProblem(error.status === 0 && error.code !== "NOT_KEPT" ? t("errors.noConnection") : t(`api.${error.code}`, error.message));
    } finally {
      setBusy(false);
    }
  }

  if (result === "on phone")
    return (
      <section className={`${ui.card} border-t-4 border-t-gold p-5`} role="status">
        <h1 className="text-2xl font-bold">{t("offline.stopSaved")}</h1>
        <p className="mt-3 text-lg">{t("offline.stopNext")}</p>
        <Link href="/op" className={`${ui.primary} mt-5 w-full`}>{t("stop.back")}</Link>
      </section>
    );
  if (result)
    return (
      <section className={`${ui.card} border-t-4 border-t-gold p-5`} role="status">
        <h1 className="text-2xl font-bold">{result.acresDone > 0 ? t("stop.saved", { done: result.acresDone }) : t("stop.none")}</h1>
        <p className="mt-3 text-lg font-semibold">{t("stop.left", { left: result.acresLeft })}</p>
        {result.next ? (
          <p className="mt-1">{t("stop.comes")} <strong><When at={result.next.startsAt} /></strong> ({[...result.next.machines, result.next.operator].filter(Boolean).join(", ")})</p>
        ) : (
          <p className="mt-1 rounded-xl bg-gold-50 p-3 text-gold-700">{t("stop.queued")}</p>
        )}
        <p className="mt-3 text-muted">{t("stop.mechanic")}</p>
        {result.acresDone > 0 && <p className="mt-3 rounded-xl bg-brand-50 p-3 font-medium">{t("stop.next")}</p>}
        <Link href="/op" className={`${ui.primary} mt-5 w-full`}>{t("stop.back")}</Link>
      </section>
    );

  const field = (name: string) => ({ name, error: wrong.includes(name) ? t(`stop.err.${name}`) : undefined });
  return (
    <section className={`${ui.card} border-t-4 border-t-gold p-5`}>
      <h1 className="text-2xl font-bold">{t("stop.title")}</h1>
      <p className="mt-1 text-muted">{t("stop.intro")}</p>
      <p className="mt-3 font-semibold">{`${job.farmerName}, ${job.field}`}</p>
      <form className="mt-5 grid gap-5" noValidate onSubmit={send}>
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">{t("stop.which")}</legend>
          <div className="grid gap-2">
            {job.machines.map((m) => (
              <label key={m.id} className="flex min-h-14 items-center gap-3 rounded-xl border border-line px-4 has-checked:border-brand-600 has-checked:bg-brand-100">
                <input type="radio" name="machineId" value={m.id} className="size-5 accent-brand-600" />
                {`${m.code} (${m.type})`}
              </label>
            ))}
          </div>
          {wrong.includes("machineId") && <span role="alert" className="text-sm text-danger">{t("stop.err.machineId")}</span>}
        </fieldset>
        <Field {...field("meterEnd")} label={t("stop.meter")} hint={t("stop.meterStart", { start: job.meterStart })} inputMode="decimal" />
        <Field {...field("acresDone")} label={t("stop.acres")} hint={t("stop.acresHint", { acres: Math.round(job.acres * 100) / 100 })} inputMode="decimal" />
        <Field {...field("note")} label={t("stop.note")} maxLength={300} />
        {problem && <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger">{problem}</p>}
        <button type="submit" className={`${ui.primary} min-h-14 text-lg`} disabled={busy}>{t(busy ? "stop.wait" : "stop.save")}</button>
      </form>
    </section>
  );
}

function Field({ label, hint, error, ...input }: { label: string; hint?: string; error: string | undefined } & ComponentProps<"input">) {
  return (
    <label className="grid gap-1.5 text-sm font-medium">
      {label}
      {hint && <span className="font-normal text-muted">{hint}</span>}
      <input {...input} autoComplete="off" className={`${ui.input} min-h-14 text-lg`} aria-invalid={Boolean(error)} />
      {error && <span role="alert" className="text-danger">{error}</span>}
    </label>
  );
}
