"use client";
import { useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { When } from "@/components/When";
import { ApiError, call } from "@/lib/api-client";
import { Notice, Section, Paged } from "@/components/kit";
import { ui } from "@/lib/ui";
import { indiaDay } from "@/shared/dates";
import type { PlanRow, QueuePlan as Plan } from "@/shared/schemas/plan";
import { Day, Problem, useErrorText } from "../khata/parts";
import { useName } from "./parts";

/** Both buttons fit on one line of a phone. */
const NARROW = "max-sm:px-2.5! max-sm:text-[0.8125rem]!";

/** One tap gives everyone in the queue a time, in the order they asked. Nothing is saved until staff accept it. The plan takes the place of the list (children). */
export function QueuePlan({ onSaved, children }: { onSaved: (day: string) => void; children: ReactNode }) {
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
      <div className="grid gap-8">
        <div className="grid gap-3">
          {saved && (
            <Notice tone="good" role="status">
              {t("plan.saved", { count: saved.booked })}
              <button type="button" className="min-h-8 font-semibold underline underline-offset-2 pointer-coarse:min-h-11" onClick={() => onSaved(saved.firstDay)}>{t("board.queue.see")}</button>
            </Notice>
          )}
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <div className="max-w-2xl flex-[1_1_18rem]">
              <h2>{t("plan.title")}</h2>
              <p className="mt-0.5 text-sm text-muted">{t("plan.help")}</p>
            </div>
            <button type="button" className={ui.primary} disabled={busy !== null} onClick={() => void preview([])}>{t(busy ? "plan.working" : "plan.start")}</button>
          </div>
          <Problem text={problem} />
        </div>
        {children}
      </div>
    );
  return (
    <div className={`grid gap-8 ${busy === "plan" ? "opacity-60" : ""}`} aria-busy={busy !== null}>
      <Section title={t("plan.preview")} note={<>{t("plan.count", { booked: booked.length, waiting: without.length })} {t("plan.previewHelp")}</>}>
        {booked.length > 0 && (
          <Paged rows={booked}>{(page) => (
            <table className="data">
              <thead>
                <tr>
                  <th>{t("home.farmer")}</th>
                  <th>{t("board.work")}</th>
                  <th>{t("board.starts")}</th>
                  <th>{t("board.with")}</th>
                  <th><span className="sr-only">{t("replan.action")}</span></th>
                </tr>
              </thead>
              <tbody>
                {page.map((row) => <Planned key={row.bookingId} row={row} busy={busy !== null} onSkip={() => void preview([...skip, row.bookingId])} />)}
              </tbody>
            </table>
          )}</Paged>
        )}
      </Section>
      {without.length > 0 && (
        <Section title={t("plan.keep")}>
          <Paged rows={without}>{(page) => (
            <ul className="divide-y divide-line border-y border-line">
              {page.map((row) => (
                <li key={row.bookingId} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3">
                  <Who row={row} />
                  <span className="flex flex-wrap items-center gap-2 text-sm text-gold-700">
                    {t(`plan.why.${row.why}`, { mm: row.rainMm, needed: plan.rainNeeded, days: plan.daysAhead })}
                    {row.why === "SKIPPED" && <button type="button" className={ui.ghost} disabled={busy !== null} onClick={() => void preview(skip.filter((id) => id !== row.bookingId))}>{t("plan.putBack")}</button>}
                  </span>
                </li>
              ))}
            </ul>
          )}</Paged>
        </Section>
      )}
      {/* Stays in sight under a long plan; on phones above the bottom menu. */}
      <div className="sticky bottom-0 z-10 grid gap-3 border-t border-line bg-surface py-3 max-lg:bottom-[calc(3.75rem+env(safe-area-inset-bottom))]">
        <Problem text={problem} />
        <div className="flex flex-wrap gap-2">
          {booked.length > 0 && <button type="button" className={`${ui.primary} ${NARROW}`} disabled={busy !== null} onClick={() => void accept()}>{busy === "save" ? t("auth.wait") : t("plan.accept", { count: booked.length })}</button>}
          <button type="button" className={`${ui.secondary} ${NARROW}`} disabled={busy !== null} onClick={() => { setPlan(null); setSkip([]); setProblem(""); }}>{t("plan.close")}</button>
        </div>
      </div>
    </div>
  );
}

function Who({ row, service = true }: { row: PlanRow; service?: boolean }) {
  const { t } = useTranslation();
  const name = useName();
  return (
    <span className="block">
      <span className="block font-medium">{row.farmerName}</span>
      <span className="block text-sm text-muted">
        {service && `${name(row.serviceName, row.serviceNameHi)}, `}{t("plan.place", { n: row.position })} · {name(row.villageName, row.villageNameHi)}
        {service && <> · {t("board.queue.wants")} <Day day={row.preferredDate} /></>}
      </span>
    </span>
  );
}

function Planned({ row, busy, onSkip }: { row: PlanRow; busy: boolean; onSkip: () => void }) {
  const { t } = useTranslation();
  const name = useName();
  const job = row.job!;
  const late = Math.round((Date.parse(indiaDay(new Date(job.startsAt))) - Date.parse(row.preferredDate)) / 86_400_000);
  return (
    <tr>
      <td><Who row={row} service={false} /></td>
      <td>
        <span className="block md:text-ink">{name(row.serviceName, row.serviceNameHi)}</span>
        <span className="block text-sm text-muted">{t("board.queue.wants")} <Day day={row.preferredDate} /></span>
      </td>
      <td>
        <span className="block font-medium text-ink"><When at={job.startsAt} /> · {t("board.slot.hoursValue", { n: row.hours })}</span>
        <span className="block text-sm text-muted">{t("plan.first", { n: job.travelMinutes })}{late > 0 && <span className="text-gold-700"> {t("plan.late", { count: late })}</span>}</span>
        {row.fullHours && <span className="block text-sm font-medium text-gold-700">{t("plan.long", { need: row.fullHours, hours: row.hours })}</span>}
      </td>
      <td>
        <span className="block whitespace-nowrap text-ink">{job.machines.join(" + ")}</span>
        <span className="block text-sm text-muted">{job.operator}</span>
      </td>
      <td className="num end"><button type="button" className={ui.quiet} disabled={busy} onClick={onSkip}>{t("plan.skip")}</button></td>
    </tr>
  );
}
