"use client";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { When } from "@/components/When";
import { ApiError } from "@/lib/api-client";
import { perform } from "@/lib/offline/store";
import { machineType } from "@/lib/machine-text";
import { stopJobSchema, type Job, type StopJobResult } from "@/shared/schemas/jobs";
import { back, CallOffice, Field, next, Note, option, other, Problem } from "../../../parts";

export type StopTarget = NonNullable<Job["stop"]> & { bookingId: number; farmerName: string; field: string; meterStart: number };

export function BackToJob({ id }: { id: number }) {
  const { t } = useTranslation();
  return <Link href={`/op/jobs/${id}`} className={back}><ArrowLeft aria-hidden className="size-5" /> {t("jobs.farmer.cancel")}</Link>;
}

/** Without signal the report is saved on the phone. The other machine can only be found once it arrives. */
export function StopJobForm({ job }: { job: StopTarget }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [wrong, setWrong] = useState<string[]>([]);
  const [result, setResult] = useState<StopJobResult | "on phone" | null>(null);
  const [note, setNote] = useState("");
  // The button that opened this, or saved it, was far down the page.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [result]);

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
      <section className="mx-auto grid w-full max-w-xl lg:mx-0 gap-4 text-[1.0625rem]" role="status">
        <h1>{t("offline.stopSaved")}</h1>
        <Note tone="warn">{t("offline.stopNext")}</Note>
        <CallOffice />
        <Link href="/op" className={`${next} mt-2`}>{t("stop.back")}</Link>
      </section>
    );
  if (result)
    return (
      <section className="mx-auto grid w-full max-w-xl lg:mx-0 gap-4 text-[1.0625rem]" role="status">
        <div>
          <h1>{result.acresDone > 0 ? t("stop.saved", { done: result.acresDone }) : t("stop.none")}</h1>
          <p className="mt-1 text-lg">{t("stop.left", { left: result.acresLeft })}</p>
        </div>
        {result.next ? (
          <p>{t("stop.comes")} <strong className="font-semibold"><When at={result.next.startsAt} /></strong> ({[...result.next.machines, result.next.operator].filter(Boolean).join(", ")})</p>
        ) : (
          <Note tone="warn">{t("stop.queued")}</Note>
        )}
        <p className="text-muted">{t("stop.mechanic")}</p>
        {result.acresDone > 0 && <p className="font-medium">{t("stop.next")}</p>}
        <Link href="/op" className={`${next} mt-2`}>{t("stop.back")}</Link>
      </section>
    );

  const field = (name: string) => ({ name, error: wrong.includes(name) ? t(`stop.err.${name}`) : undefined });
  return (
    <section className="mx-auto w-full max-w-xl lg:mx-0 text-[1.0625rem]">
      <h1>{t("stop.title")}</h1>
      <p className="mt-1 text-muted">{t("stop.intro")}</p>
      <p className="mt-3 font-semibold">{`${job.farmerName}, ${job.field}`}</p>
      <form className="mt-6 grid gap-6" noValidate onSubmit={send}>
        <fieldset>
          <legend className="mb-1.5 font-medium">{t("stop.which")}</legend>
          <div className="grid gap-2">
            {job.machines.map((m) => (
              <label key={m.id} className={`${option} gap-3`}>
                <input type="radio" name="machineId" value={m.id} defaultChecked={job.machines.length === 1} className="size-5 shrink-0 accent-brand-600" />
                {`${m.code} (${machineType(t, m.type)})`}
              </label>
            ))}
          </div>
          {wrong.includes("machineId") && <span role="alert" className="mt-1.5 block text-base text-danger">{t("stop.err.machineId")}</span>}
        </fieldset>
        <Field {...field("meterEnd")} label={t("stop.meter")} hint={t("stop.meterStart", { start: job.meterStart })} inputMode="decimal" />
        <Field {...field("acresDone")} label={t("stop.acres")} hint={t("stop.acresHint", { acres: Math.round(job.acres * 100) / 100 })} inputMode="decimal" />
        <div className="grid gap-2">
          <Field {...field("note")} label={t("stop.note")} value={note} onChange={(event) => setNote(event.target.value)} maxLength={300} />
          <div className="flex flex-wrap gap-2">
            {(t("stop.reasons", { returnObjects: true }) as string[]).map((text) => <button key={text} type="button" className={other} onClick={() => setNote(text)}>{text}</button>)}
          </div>
        </div>
        <Problem text={problem} />
        <button type="submit" className={next} disabled={busy}>{t(busy ? "stop.wait" : "stop.save")}</button>
      </form>
    </section>
  );
}
