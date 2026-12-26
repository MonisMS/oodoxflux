"use client";
import { MapPin, Tractor, UserRound } from "lucide-react";
import { useState } from "react";
import { enIN, hi } from "react-day-picker/locale";
import { useTranslation } from "react-i18next";
import { Notice } from "@/components/kit";
import { Calendar } from "@/components/ui/calendar";
import { When } from "@/components/When";
import { ui } from "@/lib/ui";
import { indiaDay, indiaHour, timeText } from "@/shared/dates";
import type { Suggestion, Times } from "@/shared/schemas/desk";

// The calendar works with the browser's own days. We keep days as text, such as 2026-06-25, so no time zone can shift them.
const toDate = (day: string) => new Date(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8)));
const toDay = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const PARTS = [["morning", 0, 12], ["afternoon", 12, 16], ["evening", 16, 24]] as const;

/** Free days on the left and the times of one day on the right. Taken times stay in view, crossed out. */
export function TimePicker({ today, day, onDay, onMonth, times, stale, chosen, lost, onPick, onNext, tool }: {
  today: string; day: string; onDay: (day: string) => void; onMonth: (month: string) => void;
  /** Nothing yet while the form does not say what the job is. */
  times: Times | undefined; stale: boolean;
  chosen: Suggestion["job"]; lost: boolean; onPick: (startsAt: string) => void; onNext: (startsAt: string) => void;
  /** Tools are collected at the office, so they need a day and no time. */
  tool: boolean;
}) {
  const { t, i18n } = useTranslation();
  // The month follows the day when the day changes elsewhere, such as after speaking.
  const [turned, setTurned] = useState<{ day: string; month: Date } | null>(null);
  const month = turned?.day === day ? turned.month : toDate(day);
  const free = times?.slots.filter((slot) => slot.job) ?? [];
  const last = toDate(today);
  last.setMonth(last.getMonth() + 12);
  return (
    <div className="@container grid gap-4">
      <div className={`grid gap-4 rounded-lg border border-line bg-surface p-3 ${tool ? "justify-items-center" : "@md:grid-cols-[14.5rem_minmax(0,1fr)]"}`}>
        <Calendar
          mode="single"
          required
          className="w-full p-0 [--cell-size:--spacing(8)] pointer-coarse:[--cell-size:--spacing(11)]"
          locale={i18n.language === "hi" ? hi : enIN}
          selected={toDate(day)}
          onSelect={(date) => onDay(toDay(date))}
          month={month}
          onMonthChange={(next) => {
            setTurned({ day, month: next });
            onMonth(toDay(next).slice(0, 7));
          }}
          showOutsideDays={false}
          startMonth={toDate(today)}
          endMonth={last}
          disabled={{ before: toDate(today) }}
          modifiers={{
            full: (date) => !tool && times?.days[toDay(date)] === 0,
            free: (date) => !tool && (times?.days[toDay(date)] ?? 0) > 0,
          }}
          modifiersClassNames={{ full: "[&>button]:text-muted-foreground [&>button]:line-through", free: "[&>button]:font-semibold" }}
        />
        {!tool && (
          <div className="grid content-start gap-3 border-line @md:max-h-80 @md:overflow-y-auto @md:border-l @md:pl-3" aria-busy={stale}>
            {!times ? (
              <p className="text-sm text-muted">{t("desk.fillFirst")}</p>
            ) : times.why === "RAIN" ? (
              <Notice tone="warn" role="status">{t("desk.rain", { mm: times.rainMm, needed: times.rainNeeded })}</Notice>
            ) : (
              <>
                <p className="text-sm font-medium" aria-live="polite">{t("desk.freeTimes", { count: free.length })}</p>
                {free.length === 0 && (
                  <Notice tone="warn" role="status">
                    {t(times.next ? "desk.dayFull" : "desk.noTime")}
                    {times.next && <button type="button" className={ui.secondary} onClick={() => onNext(times.next!)}><span>{t("desk.nextFree")} <When at={times.next} /></span></button>}
                  </Notice>
                )}
                {free.length > 0 && PARTS.map(([part, from, to]) => {
                  const slots = times.slots.filter((slot) => indiaHour(new Date(slot.startsAt)) >= from && indiaHour(new Date(slot.startsAt)) < to);
                  return slots.length > 0 && (
                    <div key={part}>
                      <h3 className="mb-1.5 text-sm text-muted">{t(`desk.part.${part}`)}</h3>
                      <div className={`grid grid-cols-[repeat(auto-fill,minmax(4.75rem,1fr))] gap-1.5 ${stale ? "opacity-60" : ""}`}>
                        {slots.map(({ startsAt, job }) => (
                          <button key={startsAt} type="button" disabled={!job} aria-pressed={chosen?.startsAt === startsAt} onClick={() => onPick(startsAt)}
                            title={job ? undefined : t("desk.taken")}
                            className="min-h-9 rounded-md border border-line-strong text-sm font-medium whitespace-nowrap hover:border-brand-600 hover:bg-brand-50 disabled:cursor-not-allowed disabled:border-transparent disabled:bg-canvas disabled:font-normal disabled:text-muted disabled:line-through aria-pressed:border-brand-600 aria-pressed:bg-brand-600 aria-pressed:text-white pointer-coarse:min-h-11">
                            {timeText(new Date(startsAt), i18n.language)}{!job && <span className="sr-only"> {t("desk.taken")}</span>}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </>
            )}
          </div>
        )}
      </div>
      {lost && <Notice tone="bad" role="alert">{t("desk.lost")}</Notice>}
      {chosen && times && (
        <div className="grid gap-2 rounded-lg bg-brand-800 px-4 py-3 text-white" aria-live="polite">
          <p className="flex flex-wrap items-baseline gap-x-3"><span className="font-serif text-xl font-semibold"><When at={chosen.startsAt} /></span> <span className="text-sm text-brand-100">{t("desk.hours", { count: times.hours })}</span></p>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <li className="flex items-center gap-1.5"><Tractor aria-hidden size={16} /> {chosen.machines.join(" + ")}</li>
            {chosen.operator && <li className="flex items-center gap-1.5"><UserRound aria-hidden size={16} /> {chosen.operator}</li>}
            <li className="flex items-center gap-1.5"><MapPin aria-hidden size={16} /> {t("desk.drive", { minutes: chosen.travelMinutes })}</li>
          </ul>
        </div>
      )}
    </div>
  );
}

/** The day a chosen time is on. */
export const dayOf = (startsAt: string) => indiaDay(new Date(startsAt));
