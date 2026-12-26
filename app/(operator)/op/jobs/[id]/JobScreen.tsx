"use client";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Camera, Phone } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { jobDisputeSchema, jobFinishSchema, jobFuelSchema, jobStartSchema, type Job, type JobDispute } from "@/shared/schemas/jobs";
import { Choice, Field, JobFacts, Panel, Problem, useProblemText } from "../../parts";
import { CashPanel } from "./CashPanel";
import { sendPhoto } from "./photo";
import { useJobAction } from "./useJobAction";

const big = `${ui.primary} min-h-16 w-full text-xl`;
const values = (event: FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  return Object.fromEntries(new FormData(event.currentTarget));
};
const number = { inputMode: "decimal", type: "text" } as const;

export function JobScreen({ id }: { id: number }) {
  const { t } = useTranslation();
  const problemText = useProblemText();
  const query = useQuery({ queryKey: ["job", id], queryFn: () => call<Job>(`/api/jobs/${id}`) });
  const job = query.data;
  return (
    <div className="mx-auto grid max-w-xl gap-4">
      <Link href="/op" className="inline-flex min-h-11 items-center gap-2 justify-self-start text-lg font-semibold text-brand-700">
        <ArrowLeft aria-hidden className="size-5" /> {t("jobs.back")}
      </Link>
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
            <a href={`tel:${job.farmerPhone}`} className={`${ui.secondary} text-lg`}>
              <Phone aria-hidden className="size-5" /> {t("jobs.call")}
            </a>
          </section>
          {job.stage === "scheduled" && <StartForm job={job} />}
          {(job.stage === "started" || (job.stage === "finished" && job.photos.length === 0)) && <Photos job={job} />}
          {job.stage === "started" && <FinishForm job={job} />}
          {job.stage !== "scheduled" && job.stage !== "started" && <FarmerPanel job={job} />}
          {job.stage !== "scheduled" && job.stage !== "started" && <CashPanel jobId={job.id} />}
          {job.stage !== "scheduled" && <Fuel job={job} />}
          {job.stage === "started" && (
            <Link href={`/op/jobs/${job.cardId}/breakdown`} className={`${ui.secondary} min-h-14 text-lg text-danger`}>
              {t("stop.broke")}
            </Link>
          )}
        </>
      )}
    </div>
  );
}

function StartForm({ job }: { job: Job }) {
  const { t } = useTranslation();
  const { busy, problem, errorOf, submit } = useJobAction(job.id);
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

function PhotoList({ job }: { job: Job }) {
  const { t } = useTranslation();
  const [missing, setMissing] = useState<number[]>([]);
  if (job.photos.length === 0) return null;
  return (
    <ul className="grid grid-cols-3 gap-2">
      {job.photos.map((photo, index) => (
        <li key={photo.id}>
          {missing.includes(photo.id) ? (
            <p className="grid aspect-square place-items-center rounded-xl border border-line p-2 text-center text-sm text-muted">{t("jobs.photo.missing")}</p>
          ) : (
          /* Private photos come from our own API, so next/image cannot fetch them. */
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo.url} onError={() => setMissing((ids) => [...ids, photo.id])} alt={t("jobs.photo.alt", { n: index + 1 })} className="aspect-square w-full rounded-xl border border-line object-cover" />
          )}
        </li>
      ))}
    </ul>
  );
}

function Photos({ job }: { job: Job }) {
  const { t } = useTranslation();
  const { busy, problem, run } = useJobAction(job.id);
  return (
    <Panel title={t("jobs.photo.title")}>
      {job.photos.length === 0 && <p className="text-lg">{t("jobs.photo.help")}</p>}
      <PhotoList job={job} />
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
            if (file) void run(() => sendPhoto(job.id, file));
          }}
        />
      </label>
    </Panel>
  );
}

function FinishForm({ job }: { job: Job }) {
  const { t } = useTranslation();
  const { busy, problem, errorOf, submit } = useJobAction(job.id);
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
                {(t("jobs.finish.reasons", { returnObjects: true }) as string[]).map((text) => (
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
  const { busy, problem, errorOf, submit, run } = useJobAction(job.id);
  const [wrong, setWrong] = useState(false);
  const [about, setAbout] = useState<JobDispute["about"] | null>(null);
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
      <PhotoList job={job} />
      {job.stage === "agreed" && <p className="rounded-xl bg-brand-100 p-4 text-lg font-semibold text-brand-800">{t("jobs.farmer.agreed")}</p>}
      {job.stage === "disputed" && <p className="rounded-xl bg-danger-50 p-4 text-lg font-semibold text-danger">{t("jobs.farmer.disputed")}</p>}
      {job.stage === "finished" && job.photos.length > 0 && !wrong && (
        <>
          <p className="text-xl font-semibold">{t("jobs.farmer.question", { name: job.farmerName })}</p>
          <Problem text={problem} />
          <button type="button" className={big} disabled={busy} onClick={() => void run(() => call<Job>(`/api/jobs/${job.id}/agree`, { method: "POST" }))}>
            {t(busy ? "auth.wait" : "jobs.farmer.agree")}
          </button>
          <button type="button" className={`${ui.secondary} min-h-16 text-xl text-danger`} disabled={busy} onClick={() => setWrong(true)}>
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
          <button type="button" className={`${ui.secondary} min-h-14 text-lg`} disabled={busy} onClick={() => setWrong(false)}>
            {t("jobs.farmer.cancel")}
          </button>
        </form>
      )}
    </Panel>
  );
}

function Fuel({ job }: { job: Job }) {
  const { t } = useTranslation();
  const { busy, problem, errorOf, submit } = useJobAction(job.id);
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
