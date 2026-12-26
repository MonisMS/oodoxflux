"use client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import type { DaySchedule, QueueRow } from "@/shared/schemas/board";
import { Day, Problem, useErrorText } from "../khata/parts";
import { BookingDialog } from "./BookingDialog";
import { DayBoard } from "./DayBoard";
import { addDays, REFRESH } from "./parts";
import { WaitingList } from "./WaitingList";

export function BoardScreen({ today, first = "board" }: { today: string; first?: "board" | "queue" }) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const [tab, setTab] = useState(first);
  const [day, setDay] = useState(today);
  const [open, setOpen] = useState<number | null>(null);
  const [saved, setSaved] = useState<{ day: string; farmer: string } | null>(null);
  const board = useQuery({ queryKey: ["board", "day", day], queryFn: () => call<DaySchedule>(`/api/schedule?date=${day}`), refetchInterval: REFRESH, placeholderData: keepPreviousData });
  const queue = useQuery({ queryKey: ["board", "queue"], queryFn: () => call<QueueRow[]>("/api/queue"), refetchInterval: REFRESH });
  const show = (next: string) => {
    setDay(next);
    setTab("board");
    setSaved(null);
  };
  const failed = tab === "board" ? board : queue;
  return (
    <div className="grid gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{t("menu.board")}</h1>
        <div className="flex gap-2" role="group" aria-label={t("menu.board")}>
          {(["board", "queue"] as const).map((name) => (
            <button key={name} type="button" aria-pressed={tab === name} onClick={() => setTab(name)} className={`min-h-12 rounded-xl border px-4 font-medium ${tab === name ? "border-brand-600 bg-brand-100" : "border-line bg-surface"}`}>
              {t(`board.tab.${name}`)}{name === "queue" && queue.data && ` (${queue.data.length})`}
            </button>
          ))}
        </div>
      </header>
      <Problem text={failed.isError ? errorText(failed.error) : undefined} />
      {tab === "board" && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={ui.secondary} onClick={() => setDay(addDays(day, -1))}>{t("board.before")}</button>
            <button type="button" className={ui.secondary} disabled={day === today} onClick={() => setDay(today)}>{t("board.today")}</button>
            <button type="button" className={ui.secondary} onClick={() => setDay(addDays(day, 1))}>{t("board.after")}</button>
            <input type="date" aria-label={t("board.slot.day")} className={`${ui.input} max-w-44`} value={day} onChange={(event) => event.target.value && setDay(event.target.value)} />
            <strong className="text-lg"><Day day={day} /></strong>
          </div>
          {board.isPending && <p>{t("jobs.loading")}</p>}
          {board.data && <div className={`grid gap-4 ${board.isPlaceholderData ? "opacity-60" : ""}`}><DayBoard data={board.data} now={board.dataUpdatedAt} onOpen={setOpen} /></div>}
        </>
      )}
      {tab === "queue" && (
        <>
          {saved && (
            <p role="status" className="flex flex-wrap items-center gap-3 rounded-xl bg-brand-50 p-3 font-medium">
              {t("board.queue.saved", { name: saved.farmer })}
              <button type="button" className={ui.secondary} onClick={() => show(saved.day)}>{t("board.queue.see")}</button>
            </p>
          )}
          {queue.isPending && <p>{t("jobs.loading")}</p>}
          {queue.data && <WaitingList rows={queue.data} onBooked={(on, farmer) => setSaved({ day: on, farmer })} onPlanned={show} />}
        </>
      )}
      {open !== null && <BookingDialog key={open} id={open} onClose={() => setOpen(null)} onMoved={(on) => { setOpen(null); show(on); }} />}
    </div>
  );
}
