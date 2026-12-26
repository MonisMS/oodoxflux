"use client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useUrlTab } from "@/lib/useUrlTab";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import type { DaySchedule, QueueRow } from "@/shared/schemas/board";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CalendarPlus, ChevronLeft, ChevronRight } from "lucide-react";
import { Notice, PageHeader, Tabs } from "@/components/kit";
import { Problem, useErrorText } from "../khata/parts";
import { BookingDialog } from "./BookingDialog";
import { DayBoard } from "./DayBoard";
import { addDays, forgetBooking, REFRESH } from "./parts";
import { WaitingList } from "./WaitingList";

const ARROW = "grid size-9 place-items-center rounded-lg text-muted hover:bg-canvas hover:text-ink pointer-coarse:size-11";

export function BoardScreen({ today }: { today: string }) {
  const { t, i18n } = useTranslation();
  const errorText = useErrorText();
  const [tab, setTab] = useUrlTab("view", ["board", "queue"], "board");
  // A link can open one booking: ?booking=12&day=2026-12-28 on the board, ?view=queue&booking=12 in the queue.
  const params = useSearchParams();
  const linked = Number(params.get("booking")) || null;
  const [day, setDay] = useState(() => (/^20\d\d-\d\d-\d\d$/.test(params.get("day") ?? "") && !Number.isNaN(Date.parse(params.get("day")!)) ? params.get("day")! : today));
  const [busyOnly, setBusyOnly] = useState(false);
  const [open, setOpen] = useState(tab === "board" ? linked : null);
  const [saved, setSaved] = useState<{ day: string; farmer: string } | null>(null);
  const board = useQuery({
    queryKey: ["board", "day", day],
    queryFn: () => call<DaySchedule>(`/api/schedule?date=${day}`),
    enabled: tab === "board",
    refetchInterval: tab === "board" ? REFRESH : false,
    placeholderData: keepPreviousData,
  });
  const queue = useQuery({
    queryKey: ["board", "queue"],
    queryFn: () => call<QueueRow[]>("/api/queue"),
    refetchInterval: tab === "queue" ? REFRESH : 30_000,
  });
  const show = (next: string) => {
    setDay(next);
    setTab("board");
    setSaved(null);
  };
  const locale = i18n.language === "hi" ? "hi-IN" : "en-IN";
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
  const longDay = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const monday = addDays(day, -((new Date(day).getUTCDay() + 6) % 7));
  const failed = tab === "board" ? board : queue;
  return (
    <div className="grid gap-6">
      <PageHeader title={t("menu.board")} note={tab === "board" ? longDay.format(new Date(day)) : t("board.queue.help")}
        actions={<Link href="/office/new-booking" className={ui.primary}><CalendarPlus aria-hidden size={18} /> {t("menu.newBooking")}</Link>} />
      <Tabs
        label={t("menu.board")}
        value={tab}
        items={[
          { value: "board", label: t("board.tab.board") },
          { value: "queue", label: t("board.tab.queue"), ...(queue.data && { count: queue.data.length }) },
        ]}
        onSelect={setTab}
      />
      <Problem text={failed.isError ? errorText(failed.error) : undefined} />
      {tab === "board" && (
        <div className="grid gap-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <div className="flex items-center">
              <button type="button" className={ARROW} aria-label={t("design.weekBefore")} onClick={() => show(addDays(day, -7))}>
                <ChevronLeft size={19} aria-hidden />
              </button>
              <button type="button" className={ui.secondary + " mx-1 min-h-9! pointer-coarse:min-h-11! px-3!"} onClick={() => show(today)}>
                {t("board.today")}
              </button>
              <button type="button" className={ARROW} aria-label={t("design.weekAfter")} onClick={() => show(addDays(day, 7))}>
                <ChevronRight size={19} aria-hidden />
              </button>
            </div>
            <div className="grid grid-cols-7 gap-1 max-xl:order-last max-xl:w-full">
              {Array.from({ length: 7 }, (_, i) => {
                const date = addDays(monday, i);
                return (
                  <button
                    type="button"
                    key={date}
                    aria-pressed={date === day}
                    aria-current={date === today ? "date" : undefined}
                    onClick={() => show(date)}
                    className="flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-2.5 text-sm whitespace-nowrap text-muted hover:bg-brand-50 hover:text-ink aria-pressed:bg-brand-600 aria-pressed:text-white max-sm:min-h-13 max-sm:flex-col max-sm:gap-0 max-sm:px-0"
                  >
                    <span>{weekday.format(new Date(date))}</span>
                    <strong className={`font-semibold ${date === today ? `underline decoration-2 underline-offset-4 ${date === day ? "" : "text-brand-700"}` : date === day ? "" : "font-medium"}`}>
                      {Number(date.slice(-2))}
                    </strong>
                  </button>
                );
              })}
            </div>
            <input name="day"
              type="date"
              aria-label={t("board.slot.day")}
              className={ui.input + " w-38! min-h-9! pointer-coarse:min-h-11! px-2.5! max-sm:ml-auto"}
              value={day}
              onChange={(e) => e.target.validity.valid && e.target.value && show(e.target.value)}
              min="1000-01-01"
              max="9999-12-24"
            />
            <label className="inline-flex min-h-9 items-center gap-2 text-sm max-sm:order-last sm:ml-auto pointer-coarse:min-h-11">
              <input name="busyOnly" type="checkbox" className="size-4 pointer-coarse:size-5" checked={busyOnly} onChange={(e) => setBusyOnly(e.target.checked)} />
              {t("design.active")}
            </label>
          </div>
          {board.isPending && <p className="text-muted">{t("jobs.loading")}</p>}
          {board.data && (
            <div inert={board.isPlaceholderData} className={`grid gap-4 ${board.isPlaceholderData ? "pointer-events-none opacity-50" : ""}`}>
              <DayBoard data={board.data} now={board.dataUpdatedAt} busyOnly={busyOnly} onOpen={setOpen} />
            </div>
          )}
        </div>
      )}
      {tab === "queue" && (
        <>
          {saved && (
            <Notice tone="good" role="status">
              {t("board.queue.saved", { name: saved.farmer })}
              <button type="button" className="min-h-8 font-semibold underline underline-offset-2 pointer-coarse:min-h-11" onClick={() => show(saved.day)}>
                {t("board.queue.see")}
              </button>
            </Notice>
          )}
          {queue.isPending && <p className="text-muted">{t("jobs.loading")}</p>}
          {queue.data && <WaitingList rows={queue.data} linked={linked} onBooked={(on, farmer) => setSaved({ day: on, farmer })} onPlanned={show} />}
        </>
      )}
      {open !== null && (
        <BookingDialog
          key={open}
          id={open}
          onClose={() => { setOpen(null); forgetBooking(); }}
          onMoved={(on) => {
            setOpen(null);
            show(on);
            forgetBooking();
          }}
        />
      )}
    </div>
  );
}
