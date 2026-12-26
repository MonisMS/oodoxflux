"use client";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "@/lib/api-client";
import { reasonLines } from "@/lib/machine-text";
import { dateText, indiaDay } from "@/shared/dates";

export const Problem = ({ text }: { text: string | undefined }) =>
  text ? <p role="alert" className="rounded-lg bg-danger-50 p-3 text-sm text-danger">{text}</p> : null;

/** A day such as 2026-06-25, in the reader's language. */
export function Day({ day }: { day: string }) {
  const { i18n } = useTranslation();
  const isoDay = day.length > 10 ? indiaDay(new Date(day)) : day;
  return <time dateTime={isoDay}>{dateText(new Date(`${isoDay}T12:00:00+05:30`), i18n.language)}</time>;
}

export function useErrorText() {
  const { t } = useTranslation();
  return (error: unknown) => {
    if (!(error instanceof ApiError)) return t("api.SERVER_ERROR");
    if (error.status === 0) return t("errors.noConnection");
    return error.reasons.length > 0 ? reasonLines(t, error.reasons).join("; ") : t(`api.${error.code}`, error.message);
  };
}

/** Runs one change, then reads the khata again. The form stays filled in when it fails. */
export function useKhataAction() {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const queries = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  async function run(work: () => Promise<unknown>): Promise<boolean> {
    setBusy(true);
    setProblem("");
    setFields({});
    try {
      await work();
      await queries.invalidateQueries({ queryKey: ["khata"] });
      return true;
    } catch (error) {
      setProblem(errorText(error));
      if (error instanceof ApiError) setFields(error.fields);
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, problem, run, setFields, errorOf: (name: string) => (fields[name] ? t(fields[name]) : undefined) };
}
