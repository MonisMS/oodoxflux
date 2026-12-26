"use client";
import { useTranslation } from "react-i18next";
import { dateText, timeText } from "@/shared/dates";

/** A day and time in India, in the reader's language. */
export function When({ at }: { at: string }) {
  const { i18n } = useTranslation();
  const date = new Date(at);
  // The server and the browser can write "am" differently, which is harmless.
  return <time dateTime={at} suppressHydrationWarning>{`${dateText(date, i18n.language)}, ${timeText(date, i18n.language)}`}</time>;
}
