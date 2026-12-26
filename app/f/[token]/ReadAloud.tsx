"use client";
import { useTranslation } from "react-i18next";
import { ListenButton } from "@/components/ListenButton";
import { dateText, fromIndia, timeText } from "@/shared/dates";
import type { FarmerPortalData } from "@/shared/schemas/portal";

/** What the farmer needs to know, in short spoken lines. */
export function ReadAloud({ name, data, newTimes, toAnswer }: { name: string; data: FarmerPortalData; newTimes: number; toAnswer: number }) {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const open = data.bookings.filter((b) => ["queued", "scheduled", "in_progress"].includes(b.status)).slice(0, 4);
  const due = Number(data.summary.balanceDue);
  const lines = [
    t("listen.hello", { name }),
    ...(newTimes > 0 ? [t("listen.newTime")] : []),
    ...(toAnswer > 0 ? [t("listen.answer")] : []),
    ...(open.length === 0 ? [t("listen.noBookings")] : []),
    ...open.map((b) => {
      const work = (language === "hi" && b.serviceNameHi) || b.serviceName;
      if (b.status === "in_progress") return t("listen.working", { work });
      if (b.startsAt) {
        const at = new Date(b.startsAt);
        return t(b.operatorName ? "listen.bookedWith" : "listen.booked", { work, day: dateText(at, language), time: timeText(at, language), operator: b.operatorName });
      }
      if (b.waitingForRain) return t("listen.rain", { work, mm: b.rainMm ?? 0 });
      return t(b.queuePosition ? "listen.queued" : "listen.waiting", { work, day: dateText(fromIndia(b.preferredDate, 12), language), position: b.queuePosition });
    }),
    due > 0 ? t("listen.due", { amount: due.toLocaleString("en-IN") }) : t("listen.clear"),
  ];
  // Not on the saved copy: old times and amounts would sound like today's.
  return <div className="live-only"><ListenButton key={language} lines={lines} /></div>;
}
