"use client";
import { format } from "date-fns";
import { MapPin, Tractor, UserRound } from "lucide-react";
import { useState, useSyncExternalStore, type ComponentProps } from "react";
import { enIN, hi } from "react-day-picker/locale";
import { useTranslation } from "react-i18next";
import { Notice } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Calendar, CalendarDayButton } from "@/components/ui/calendar";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { indiaDay, timeText } from "@/shared/dates";
import type { Suggestion, Times } from "@/shared/schemas/desk";

// The calendar works with the browser's own days. We keep days as text, such as 2026-06-25, so no time zone can shift them.
const toDate = (day: string) => new Date(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8)));
const toDay = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

// 12 or 24 hours is this person's own choice, so this browser remembers it.
const CLOCK = "clock";
const listeners = new Set<() => void>();
const watchClock = (changed: () => void) => {
  listeners.add(changed);
  return () => void listeners.delete(changed);
};
const readClock = () => (localStorage.getItem(CLOCK) === "24h" ? "24h" : "12h");
const saveClock = (clock: string) => {
  localStorage.setItem(CLOCK, clock);
  listeners.forEach((changed) => changed());
};

/** A day: a dot under today, and the month's name on the first day of the next month. */
function Day({ children, ...props }: ComponentProps<typeof CalendarDayButton>) {
  const { i18n } = useTranslation();
  const { day, modifiers } = props;
  return (
    <CalendarDayButton {...props}>
      {day.outside && day.date.getDate() === 1 && <span className="absolute top-1 left-1 text-[0.5625rem]! leading-none uppercase">{format(day.date, "MMM", { locale: i18n.language === "hi" ? hi : enIN })}</span>}
      {children}
      {modifiers.today && <span aria-hidden className="absolute bottom-1.5 size-1 rounded-full bg-current" />}
    </CalendarDayButton>
  );
}
/** "December 2026", with the year quieter. */
function Caption({ children, ...props }: ComponentProps<"span">) {
  const [month, year] = String(children).split(" ");
  return <span {...props}>{month} <span className="font-normal text-muted-foreground">{year}</span></span>;
}

/** Laid out like cal.com: days that have a free time are filled, and the free times of the chosen day are listed beside them. */
export function TimePicker({ today, day, onDay, onMonth, times, stale, chosen, lost, onPick, onNext, tool }: {
  today: string; day: string; onDay: (day: string) => void; onMonth: (month: string) => void;
  /** Nothing yet while they load. */
  times: Times | undefined; stale: boolean;
  chosen: Suggestion["job"]; lost: boolean; onPick: (startsAt: string) => void; onNext: (startsAt: string) => void;
  /** Tools are collected at the office, so they need a day and no time. */
  tool: boolean;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language === "hi" ? hi : enIN;
  const clock = useSyncExternalStore(watchClock, readClock, () => "12h" as const);
  // The month follows the day when the day changes elsewhere, such as after speaking.
  const [turned, setTurned] = useState<{ day: string; month: Date } | null>(null);
  const month = turned?.day === day ? turned.month : toDate(day);
  const free = times?.slots.filter((slot) => slot.job) ?? [];
  const last = toDate(today);
  last.setMonth(last.getMonth() + 12);
  // Weeks that are long past only take up room.
  const from = toDate(today);
  from.setDate(from.getDate() - from.getDay() - 14);
  return (
    <div className="@container grid gap-4">
      <div className={`grid overflow-hidden rounded-xl border border-border bg-background ${tool ? "" : "@[30rem]:grid-cols-[minmax(0,1fr)_12.75rem] @[36rem]:grid-cols-[minmax(0,1fr)_15rem]"}`}>
        <Calendar
          mode="single"
          required
          className="w-full p-4 [--cell-size:--spacing(8)]"
          classNames={{
            nav: "absolute top-0 right-0 flex items-center gap-1",
            month_caption: "flex h-(--cell-size) items-center",
            caption_label: "text-base font-semibold select-none",
            weekdays: "flex gap-1",
            weekday: "flex-1 text-xs font-semibold uppercase select-none",
            week: "mt-1 hidden w-full gap-1 has-[td:not([data-hidden])]:flex",
            day: "group/day relative aspect-square h-full w-full p-0 text-center select-none",
            today: "",
            outside: "",
            disabled: "text-muted-foreground opacity-60",
          }}
          components={{ DayButton: Day, CaptionLabel: Caption }}
          formatters={{ formatWeekdayName: (date) => format(date, "EEE", { locale }) }}
          locale={locale}
          weekStartsOn={0}
          fixedWeeks
          today={toDate(today)}
          selected={toDate(day)}
          onSelect={(date) => onDay(toDay(date))}
          month={month}
          onMonthChange={(next) => {
            setTurned({ day, month: next });
            onMonth(toDay(next).slice(0, 7));
          }}
          startMonth={toDate(today)}
          endMonth={last}
          hidden={{ before: from }}
          disabled={{ before: toDate(today) }}
          modifiers={{ open: (date) => toDay(date) >= today && (tool || times?.days[toDay(date)] !== 0) }}
          modifiersClassNames={{ open: "[&>button:not([data-selected-single=true])]:bg-brand-100 [&>button]:font-semibold [&>button:not([data-selected-single=true]):hover]:bg-brand-100 [&>button:not([data-selected-single=true]):hover]:ring-1" }}
        />
        {!tool && (
          <div className="border-t border-border @[30rem]:border-t-0 @[30rem]:border-l" aria-busy={stale}>
            <div className="flex flex-col gap-3 p-4 @[30rem]:px-3">
              <div className="flex h-9 shrink-0 items-center justify-between gap-2">
                <h3 className="text-base font-semibold whitespace-nowrap" aria-live="polite">
                  {format(toDate(day), "EEE", { locale })} <span className="font-normal text-muted-foreground">{i18n.language === "hi" ? toDate(day).getDate() : format(toDate(day), "do")}</span>
                  <span className="sr-only"> {times && t("desk.freeTimes", { count: free.length })}</span>
                </h3>
                <ToggleGroup type="single" size="sm" value={clock} onValueChange={(next) => next && saveClock(next)} aria-label={t("desk.clock")} className="rounded-md bg-secondary p-0.5" spacing={1}>
                  {(["12h", "24h"] as const).map((each) => (
                    <ToggleGroupItem key={each} value={each} className="h-7 px-1.5 text-xs text-muted-foreground hover:bg-transparent data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-xs">{t(`desk.${each}`)}</ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </div>
              {!times ? (
                <p className="text-sm text-muted-foreground">{t("jobs.loading")}</p>
              ) : times.why === "RAIN" ? (
                <Notice tone="warn" role="status">{t("desk.rain", { mm: times.rainMm, needed: times.rainNeeded })}</Notice>
              ) : free.length === 0 ? (
                <div role="status" className="grid gap-3 text-sm text-muted-foreground">
                  {t(times.next ? "desk.dayFull" : "desk.noTime")}
                  {times.next && <Button type="button" variant="outline" className="h-auto border-input whitespace-normal" onClick={() => onNext(times.next!)}><span>{t("desk.nextFree")} {format(toDate(dayOf(times.next)), "d MMM", { locale })}, {timeText(new Date(times.next), i18n.language, clock)}</span></Button>}
                </div>
              ) : (
                // Small blocks, so a whole day fits without scrolling.
                <div className={`grid grid-cols-4 gap-1.5 @[30rem]:grid-cols-3 ${stale ? "opacity-60" : ""}`}>
                  {free.map(({ startsAt }) => (
                    <Button key={startsAt} type="button" size="sm" variant={chosen?.startsAt === startsAt ? "default" : "outline"} aria-pressed={chosen?.startsAt === startsAt} onClick={() => onPick(startsAt)} className="h-8 w-full border border-input px-0 text-xs aria-pressed:border-primary pointer-coarse:h-11">
                      {timeText(new Date(startsAt), i18n.language, clock)}
                    </Button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
      {lost && <Notice tone="bad" role="alert">{t("desk.lost")}</Notice>}
      {times?.rough && (
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {chosen && <strong className="font-semibold text-foreground">{format(toDate(dayOf(chosen.startsAt)), "d MMM", { locale })}, {timeText(new Date(chosen.startsAt), i18n.language, clock)}. </strong>}
          {t(chosen ? "desk.roughPicked" : "desk.rough")}
        </p>
      )}
      {chosen && times && !times.rough && (
        <div className="grid gap-2 rounded-lg bg-brand-800 px-4 py-3 text-white" aria-live="polite">
          <p className="flex flex-wrap items-baseline gap-x-3"><span className="font-serif text-xl font-semibold">{format(toDate(dayOf(chosen.startsAt)), "d MMM", { locale })}, {timeText(new Date(chosen.startsAt), i18n.language, clock)}</span> <span className="text-sm text-brand-100">{t("desk.hours", { count: times.hours })}</span></p>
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
