"use client";
import { CalendarClock } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { enIN, hi } from "react-day-picker/locale";
import { Notice, Sheet } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { call } from "@/lib/api-client";
import { rupees } from "@/shared/money";
import { toDate, toDay } from "../../new-booking/TimePicker";
import { Day, Problem, useKhataAction } from "../parts";

/** The day the farmer said they will pay. Until then no reminder goes out. */
export function PayLater({ farmerId, today, due, promisedOn }: { farmerId: number; today: string; due: string; promisedOn: string | null }) {
  const { t, i18n } = useTranslation();
  const { busy, problem, run, errorOf } = useKhataAction();
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState<string>();
  if (Number(due) <= 0) return null;
  const missed = promisedOn !== null && promisedOn < today;
  const send = (next: string | null) => run(() => call(`/api/khata/${farmerId}/promise`, { body: { day: next } }));
  const start = () => { setDay(promisedOn && !missed ? promisedOn : undefined); setOpen(true); };
  const last = toDate(today);
  last.setFullYear(last.getFullYear() + 1);
  return (
    <div className="mt-5 border-t border-line pt-5">
      {promisedOn ? (
        <Notice tone={missed ? "bad" : "good"}>
          <div className="grid gap-2">
            <p className="font-medium">{t(missed ? "khata.promise.missed" : "khata.promise.on")} <Day day={promisedOn} /></p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" className="border-input pointer-coarse:h-11" disabled={busy} onClick={start}>{t("khata.promise.change")}</Button>
              <Button type="button" variant="ghost" size="sm" className="pointer-coarse:h-11" disabled={busy} onClick={() => void send(null)}>{t("khata.promise.remove")}</Button>
            </div>
          </div>
        </Notice>
      ) : <Button type="button" variant="outline" className="h-10 border-input pointer-coarse:h-11" aria-haspopup="dialog" onClick={start}><CalendarClock aria-hidden /> {t("khata.promise.add")}</Button>}
      {!open && problem && <div className="mt-3"><Problem text={problem} /></div>}
      <Sheet title={t("khata.promise.title")} note={t("khata.pay.owes", { amount: rupees(due) })} open={open} onClose={() => setOpen(false)}>
        <div className="grid justify-items-start gap-4">
          <p>{t("khata.promise.help")}</p>
          <Calendar mode="single" required locale={i18n.language === "hi" ? hi : enIN} className="w-full max-w-sm rounded-xl border border-border [--cell-size:--spacing(10)]"
            startMonth={toDate(today)} endMonth={last} disabled={{ before: toDate(today), after: last }} today={toDate(today)}
            defaultMonth={toDate(day ?? today)} selected={day ? toDate(day) : undefined} onSelect={(date) => setDay(toDay(date))} />
          <Problem text={errorOf("day") ?? (problem || undefined)} />
          <Button type="button" size="lg" disabled={busy || !day} onClick={() => void send(day!).then((saved) => saved && setOpen(false))}>
            {busy ? t("auth.wait") : day ? <>{t("khata.promise.save")} <Day day={day} /></> : t("khata.promise.choose")}
          </Button>
        </div>
      </Sheet>
    </div>
  );
}
