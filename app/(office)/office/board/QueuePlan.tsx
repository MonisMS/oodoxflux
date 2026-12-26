"use client";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { When } from "@/components/When";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { indiaDay } from "@/shared/dates";
import type { PlanRow, QueuePlan as Plan } from "@/shared/schemas/plan";
import { Day, Problem, useErrorText } from "../khata/parts";
import { useName } from "./parts";

/** One tap gives everyone in the queue a time, in the order they asked. Nothing is saved until staff accept it. */
export function QueuePlan({ onSaved }: { onSaved: (day: string) => void }) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const queries = useQueryClient();
  const [plan, setPlan] = useState<Plan | null>(null);
  const [skip, setSkip] = useState<number[]>([]);
  const [busy, setBusy] = useState<"plan" | "save" | null>(null);
  const [problem, setProblem] = useState("");
  const [saved, setSaved] = useState<{ booked: number; firstDay: string } | null>(null);

  async function preview(leaveOut: number[]) {
    setBusy("plan");
    setProblem("");
    setSaved(null);
    try {
      setPlan(await call<Plan>("/api/queue/plan/preview", { body: { skip: leaveOut } }));
      setSkip(leaveOut);
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(null);
    }
  }
  async function accept() {
    if (!plan) return;
    setBusy("save");
    setProblem("");
    const jobs = plan.rows.flatMap((row) => (row.job ? [{ bookingId: row.bookingId, startsAt: row.job.startsAt, machineIds: row.job.machineIds, operatorId: row.job.operatorId }] : []));
    try {
      setSaved(await call<{ booked: number; firstDay: string }>("/api/queue/plan", { body: { skip, madeAt: plan.madeAt, jobs } }));
      setPlan(null);
      setSkip([]);
    } catch (error) {
      // Someone booked or moved a job meanwhile: show the plan as it is now, and say so.
      if (error instanceof ApiError && error.code === "PREVIEW_OLD") await preview(skip);
      setProblem(errorText(error));
    } finally {
      void queries.invalidateQueries({ queryKey: ["board"] });
      setBusy(null);
    }
  }
  const booked = plan?.rows.filter((row) => row.job) ?? [];
  const without = plan?.rows.filter((row) => !row.job) ?? [];
  if (!plan)
    return (
      <div className="grid gap-3">
        {saved && (
          <p role="status" className="flex flex-wrap items-center gap-3 rounded-xl bg-brand-50 p-3 font-medium">
            {t("plan.saved", { count: saved.booked })}
            <button type="button" className={ui.secondary} onClick={() => onSaved(saved.firstDay)}>{t("board.queue.see")}</button>
          </p>
        )}
        <div className={`${ui.card} flex flex-wrap items-center justify-between gap-3 border-brand-600 p-4`}>
          <div className="min-w-60 flex-1">
            <p className="font-bold">{t("plan.title")}</p>
            <p className="text-sm text-muted">{t("plan.help")}</p>
          </div>
          <button type="button" className={ui.primary} disabled={busy !== null} onClick={() => void preview([])}>{t(busy ? "plan.working" : "plan.start")}</button>
        </div>
        <Problem text={problem} />
      </div>
    );
  return (
    <section className={`${ui.card} grid gap-4 border-brand-600 p-4 sm:p-6 ${busy === "plan" ? "opacity-60" : ""}`} aria-busy={busy !== null}>
      <header>
        <h2 className="text-lg font-bold">{t("plan.preview")}</h2>
        <p className="text-sm text-muted">{t("plan.previewHelp")}</p>
        <p className="mt-2 font-medium">{t("plan.count", { booked: booked.length, waiting: without.length })}</p>
      </header>
      <Problem text={problem} />
      {booked.length > 0 && (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {booked.map((row) => <Planned key={row.bookingId} row={row} busy={busy !== null} onSkip={() => void preview([...skip, row.bookingId])} />)}
        </ul>
      )}
      {without.length > 0 && (
        <div>
          <h3 className="font-semibold">{t("plan.keep")}</h3>
          <ul className="mt-2 divide-y divide-line rounded-xl border border-line">
            {without.map((row) => (
              <li key={row.bookingId} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <Who row={row} />
                <span className="flex flex-wrap items-center gap-2 text-sm font-medium text-gold-700">
                  {t(`plan.why.${row.why}`, { mm: row.rainMm, needed: plan.rainNeeded, days: plan.daysAhead })}
                  {row.why === "SKIPPED" && <button type="button" className={ui.secondary} disabled={busy !== null} onClick={() => void preview(skip.filter((id) => id !== row.bookingId))}>{t("plan.putBack")}</button>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {booked.length > 0 && <button type="button" className={ui.primary} disabled={busy !== null} onClick={() => void accept()}>{busy === "save" ? t("auth.wait") : t("plan.accept", { count: booked.length })}</button>}
        <button type="button" className={`${ui.secondary} min-h-12`} disabled={busy !== null} onClick={() => { setPlan(null); setSkip([]); setProblem(""); }}>{t("plan.close")}</button>
      </div>
    </section>
  );
}

function Who({ row }: { row: PlanRow }) {
  const { t } = useTranslation();
  const name = useName();
  return (
    <span>
      <span className="font-semibold">{row.farmerName}</span>
      <span className="block text-sm text-muted">{name(row.serviceName, row.serviceNameHi)}, {t("plan.place", { n: row.position })} · {name(row.villageName, row.villageNameHi)} · {t("board.queue.wants")} <Day day={row.preferredDate} /></span>
    </span>
  );
}

function Planned({ row, busy, onSkip }: { row: PlanRow; busy: boolean; onSkip: () => void }) {
  const { t } = useTranslation();
  const job = row.job!;
  const late = Math.round((Date.parse(indiaDay(new Date(job.startsAt))) - Date.parse(row.preferredDate)) / 86_400_000);
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 p-3">
      <Who row={row} />
      <span className="flex flex-1 flex-wrap items-center justify-end gap-3 text-right">
        <span>
          <strong className="block"><When at={job.startsAt} /> · {t("board.slot.hoursValue", { n: row.hours })}</strong>
          <span className="block text-sm">{[job.machines.join(" + "), job.operator].filter(Boolean).join(", ")}</span>
          <span className="block text-sm text-muted">{t("plan.first", { n: job.travelMinutes })}{late > 0 && <span className="text-gold-700"> {t("plan.late", { count: late })}</span>}</span>
          {row.fullHours && <span className="block text-sm font-medium text-gold-700">{t("plan.long", { need: row.fullHours, hours: row.hours })}</span>}
        </span>
        <button type="button" className={ui.secondary} disabled={busy} onClick={onSkip}>{t("plan.skip")}</button>
      </span>
    </li>
  );
}
