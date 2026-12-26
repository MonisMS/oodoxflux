"use client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import type { DaySchedule, QueueRow } from "@/shared/schemas/board";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Problem, useErrorText } from "../khata/parts";
import { BookingDialog } from "./BookingDialog";
import { DayBoard } from "./DayBoard";
import { addDays, REFRESH } from "./parts";
import { WaitingList } from "./WaitingList";

export function BoardScreen({ today, initialQueue }: { today: string; initialQueue: boolean }) {
  const { t, i18n } = useTranslation();
  const errorText = useErrorText();
  const [tab, setTab] = useState<"board" | "queue">(initialQueue ? "queue" : "board");
  const [day, setDay] = useState(today);
  const [open, setOpen] = useState<number | null>(null);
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
  const weekday = new Intl.DateTimeFormat(i18n.language === "hi" ? "hi-IN" : "en-IN", {
    weekday: "short",
    timeZone: "UTC",
  });
  const monday = addDays(day, -((new Date(day).getUTCDay() + 6) % 7));
  const failed = tab === "board" ? board : queue;
  return (
    <div className="grid gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{t("menu.board")}</h1>
        <div className="flex gap-2" role="group" aria-label={t("menu.board")}>
          {(["board", "queue"] as const).map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={tab === name}
              onClick={() => setTab(name)}
              className={`min-h-12 rounded-xl border px-4 font-medium ${tab === name ? "border-brand-600 bg-brand-100" : "border-line bg-surface"}`}
            >
              {t(`board.tab.${name}`)}
              {name === "queue" && queue.data && ` (${queue.data.length})`}
            </button>
          ))}
        </div>
      </header>
      <Problem text={failed.isError ? errorText(failed.error) : undefined} />
      {tab === "board" && (
        <>
          <section className={ui.card + " p-3 sm:p-5"}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                type="date"
                aria-label={t("board.slot.day")}
                className={ui.input + " max-w-36 font-semibold px-2!"}
                value={day}
                onChange={(e) => e.target.validity.valid && e.target.value && show(e.target.value)}
                min="1000-01-01"
                max="9999-12-24"
              />
              <div className="flex shrink-0 items-center justify-between gap-1">
                <button
                  type="button"
                  className="grid size-11 place-items-center rounded-xl hover:bg-canvas"
                  aria-label={t("design.weekBefore")}
                  onClick={() => show(addDays(day, -7))}
                >
                  <ChevronLeft />
                </button>
                <button type="button" className={ui.secondary + " whitespace-nowrap px-3!"} onClick={() => show(today)}>
                  {t("board.today")}
                </button>
                <button
                  type="button"
                  className="grid size-11 place-items-center rounded-xl hover:bg-canvas"
                  aria-label={t("design.weekAfter")}
                  onClick={() => show(addDays(day, 7))}
                >
                  <ChevronRight />
                </button>
              </div>
            </div>
            <div className="week mt-4 grid grid-cols-7 gap-1 sm:gap-3">
              {Array.from({ length: 7 }, (_, i) => {
                const date = addDays(monday, i);
                return (
                  <button
                    type="button"
                    key={date}
                    aria-pressed={date === day}
                    aria-current={date === today ? "date" : undefined}
                    onClick={() => show(date)}
                  >
                    <span>{weekday.format(new Date(date))}</span>
                    <strong>{Number(date.slice(-2))}</strong>
                  </button>
                );
              })}
            </div>
          </section>
          {board.isPending && <p>{t("jobs.loading")}</p>}
          {board.data && (
            <div
              inert={board.isPlaceholderData}
              className={`grid gap-4 ${board.isPlaceholderData ? "pointer-events-none opacity-50" : ""}`}
            >
              <DayBoard data={board.data} now={board.dataUpdatedAt} onOpen={setOpen} />
            </div>
          )}
        </>
      )}
      {tab === "queue" && (
        <>
          {saved && (
            <p role="status" className="flex flex-wrap items-center gap-3 rounded-xl bg-brand-50 p-3 font-medium">
              {t("board.queue.saved", { name: saved.farmer })}
              <button type="button" className={ui.secondary} onClick={() => show(saved.day)}>
                {t("board.queue.see")}
              </button>
            </p>
          )}
          {queue.isPending && <p>{t("jobs.loading")}</p>}
          {queue.data && <WaitingList rows={queue.data} onBooked={(on, farmer) => setSaved({ day: on, farmer })} onPlanned={show} />}
        </>
      )}
      {open !== null && (
        <BookingDialog
          key={open}
          id={open}
          onClose={() => setOpen(null)}
          onMoved={(on) => {
            setOpen(null);
            show(on);
          }}
        />
      )}
    </div>
  );
}
