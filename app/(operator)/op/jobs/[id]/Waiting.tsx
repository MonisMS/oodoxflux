"use client";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { z } from "zod";
import { CloudOff } from "lucide-react";
import type { Action, Entry } from "@/lib/offline/project";
import { discard, removedWith, resend } from "@/lib/offline/store";
import { ui } from "@/lib/ui";
import { fieldCashSchema } from "@/shared/schemas/billing";
import { jobFinishSchema, jobFuelSchema, jobStartSchema, stopJobSchema } from "@/shared/schemas/jobs";
import { Field, Panel, Problem } from "../../parts";

/** The numbers an operator can put right when the office's checks refuse an entry. */
const NUMBERS: Partial<Record<Action, { schema: z.ZodType; labels: Record<string, string> }>> = {
  start: { schema: jobStartSchema, labels: { hourMeterStart: "jobs.start.meter" } },
  fuel: { schema: jobFuelSchema, labels: { litres: "jobs.fuel.litres", amount: "jobs.fuel.amount", hourMeter: "jobs.fuel.meter" } },
  finish: { schema: jobFinishSchema, labels: { hourMeterEnd: "jobs.finish.meter", acres: "jobs.finish.acres", stuckMinutes: "jobs.finish.minutes" } },
  breakdown: { schema: stopJobSchema, labels: { meterEnd: "stop.meter", acresDone: "stop.acres" } },
  cash: { schema: fieldCashSchema, labels: { amount: "khata.pay.amount" } },
};

/** What was done on this job without signal, and what to do if the office's checks refuse it. */
export function Waiting({ entries }: { entries: Entry[] }) {
  const { t } = useTranslation();
  const refused = entries.find((entry) => entry.refused);
  if (refused) return <Refused key={refused.seq} entry={refused} />;
  if (entries.length === 0) return null;
  return (
    <p className="flex items-start gap-2 text-base text-gold-700">
      <CloudOff aria-hidden className="mt-0.5 size-5 shrink-0" />
      <span><strong>{t("offline.onPhone")}</strong> {entries.map((entry) => t(`offline.step.${entry.action}`)).join(", ")}</span>
    </p>
  );
}

function Refused({ entry }: { entry: Entry }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { code, message, fields } = entry.refused!;
  const body = (entry.body ?? {}) as Record<string, unknown>;
  const numbers = NUMBERS[entry.action];
  const labels = Object.entries(numbers?.labels ?? {}).filter(([name]) => name !== "stuckMinutes" || Number(body.stuckMinutes) > 0);
  const hours = (at: number) => new Date(at).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });

  async function run(work: () => Promise<void>) {
    setBusy(true);
    try {
      await work();
    } finally {
      setBusy(false);
    }
  }
  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!numbers) return void run(() => resend(entry));
    const checked = numbers.schema.safeParse({ ...body, ...Object.fromEntries(new FormData(event.currentTarget)) });
    setErrors(checked.success ? {} : Object.fromEntries(checked.error.issues.map((issue) => [issue.path.join("."), issue.message])));
    if (checked.success) void run(() => resend(entry, checked.data));
  }
  const errorOf = (name: string) => {
    const key = errors[name] ?? fields[name];
    return key && t(key.startsWith("jobs.") || key.startsWith("stop.") || key.startsWith("khata.") ? key : `stop.err.${name}`, key);
  };
  return (
    <Panel title={`${t(`offline.step.${entry.action}`)} · ${hours(entry.doneAt)}`}>
      <Problem text={`${t("offline.notTaken")} ${t(`api.${code}`, message)}`} />
      {entry.action === "agree" ? (
        <p className="text-base text-muted">{t("offline.agreeRefused")}</p>
      ) : (
        <form className="grid gap-4" noValidate onSubmit={send}>
          {labels.map(([name, label]) => (
            <Field key={name} name={name} inputMode="decimal" label={t(label)} defaultValue={String(body[name] ?? "")} error={errorOf(name)} />
          ))}
          <button type="submit" className={`${ui.primary} min-h-16 w-full text-xl`} disabled={busy}>{t(busy ? "auth.wait" : "offline.sendAgain")}</button>
        </form>
      )}
      <p className="text-base text-muted">{t("offline.callOffice")}</p>
      <button type="button" className={`${ui.secondary} min-h-14 text-lg text-danger!`} disabled={busy} onClick={() => (sure ? void run(() => discard(entry)) : setSure(true))}>
        {sure ? t("offline.removeSure", { count: removedWith(entry).length }) : t("offline.remove")}
      </button>
    </Panel>
  );
}
