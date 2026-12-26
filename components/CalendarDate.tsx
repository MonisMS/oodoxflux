"use client";
import { useTranslation } from "react-i18next";
import { fromIndia } from "@/shared/dates";

/** Show a date-only value without shifting it to the reader's time zone. */
export function CalendarDate({ day }: { day: string }) {
  const { i18n } = useTranslation();
  return <time dateTime={day}>{fromIndia(day, 12).toLocaleDateString(i18n.language === "hi" ? "hi-IN" : "en-IN", {
    day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata",
  })}</time>;
}
