"use client";
import { useEffect, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import { call } from "@/lib/api-client";
import { timeText } from "@/shared/dates";
import type { FarmerPortalData, PortalBooking } from "@/shared/schemas/portal";

const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
const TICK = 5_000;
const CHECK = 20_000;

function onTick(changed: () => void) {
  const timer = setInterval(changed, TICK);
  return () => clearInterval(timer);
}
const clock = () => Math.floor(Date.now() / TICK) * TICK;

/** What a farmer sees move: a job's state, its times and its steps. */
const signature = (bookings: PortalBooking[]) => JSON.stringify(bookings.map((b) => [b.id, b.status, b.startsAt, b.endsAt, b.startedAt, b.steps, b.answer, b.queuePosition]));

/** Reads the page again when a job has moved on, such as when the operator presses Start. */
export function useLiveJobs(token: string, bookings: PortalBooking[]) {
  const router = useRouter();
  const seen = signature(bookings);
  const watch = bookings.some((b) => ["queued", "scheduled", "in_progress"].includes(b.status));
  useEffect(() => {
    if (!watch) return;
    const timer = setInterval(async () => {
      if (document.hidden || !navigator.onLine) return;
      // A missed check is harmless: the next one comes soon.
      const fresh = await call<FarmerPortalData>(`/api/f/${encodeURIComponent(token)}`).catch(() => null);
      if (fresh && signature(fresh.bookings) !== seen) router.refresh();
    }, CHECK);
    return () => clearInterval(timer);
  }, [router, seen, token, watch]);
}

/**
 * Today's job as it goes: when the machine leaves, reaches the field and finishes, with a dot at the present moment.
 * The times are the planned ones until the operator presses Start. The machine itself is not followed.
 */
export function LiveJob({ job }: { job: PortalBooking }) {
  const { t, i18n } = useTranslation();
  const now = useSyncExternalStore(onTick, clock, () => 0);
  if (!now || !job.startsAt || !job.endsAt || !job.leavesAt) return null;

  const planned = Date.parse(job.startsAt);
  const leaves = Date.parse(job.leavesAt);
  const started = job.status === "in_progress" ? Date.parse(job.startedAt ?? job.startsAt) : null;
  const reaches = started ?? planned;
  const ends = reaches + Date.parse(job.endsAt) - planned;
  // An old job that nobody closed is not live, and one after tomorrow has only its date.
  if (planned - now > DAY || now - ends > DAY / 2) return null;

  const state = started ? (now < ends ? "working" : "finishing") : now < leaves ? "waiting" : now < planned ? "coming" : "late";
  const left = (to: number) => {
    const minutes = Math.max(1, Math.ceil(Math.abs(to - now) / MINUTE));
    const h = Math.floor(minutes / 60);
    return h ? t("live.hours", { h, m: minutes % 60 }) : t("live.minutes", { m: minutes });
  };
  const part = (from: number, to: number) => Math.min(1, Math.max(0, (now - from) / Math.max(to - from, MINUTE)));
  const at = started ? 50 + 50 * Math.min(part(reaches, ends), 0.97) : 50 * (now < leaves ? 0 : part(leaves, planned));
  const time = (value: number) => timeText(new Date(value), i18n.language);
  const points = [
    { label: t("live.leaves"), time: leaves, passed: now >= leaves },
    { label: t(started ? "live.started" : "live.reaches"), time: reaches, passed: started !== null },
    { label: t("live.ends"), time: ends, passed: false },
  ];

  return (
    <div className="live live-only" data-state={state}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p role="status" className="flex items-center gap-2 font-semibold"><span aria-hidden className="live-dot" />{t(`live.${state}`)}</p>
        {state !== "finishing" && <p className="text-lg font-bold">{t(`live.${state}Left`, { time: left(started ? ends : planned) })}</p>}
      </div>
      <div aria-hidden className="live-line">
        <span style={{ width: `${at}%` }} />
        <i style={{ left: `${at}%` }} />
      </div>
      <ol className="flex justify-between gap-2 text-sm">
        {points.map((point) => (
          <li key={point.label} className={`flex-1 first:text-left text-center last:text-right ${point.passed ? "text-ink" : "text-muted"}`}>
            {point.label}<b className="block text-base text-ink">{time(point.time)}</b>
          </li>
        ))}
      </ol>
    </div>
  );
}
