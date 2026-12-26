"use client";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "@/lib/api-client";

/** Runs one change, then reads the list again. The form stays filled in when it fails. */
export function useAction(queryKey: string) {
  const { t } = useTranslation();
  const queries = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  async function run<T>(work: () => Promise<T>, done?: (result: T) => void) {
    setBusy(true);
    setProblem("");
    setFields({});
    try {
      const result = await work();
      done?.(result);
      await queries.invalidateQueries({ queryKey: [queryKey] });
    } catch (error) {
      if (!(error instanceof ApiError)) return setProblem(t("api.SERVER_ERROR"));
      setProblem(error.status === 0 ? t("errors.noConnection") : t(`api.${error.code}`, error.message));
      setFields(error.fields);
    } finally {
      setBusy(false);
    }
  }
  return { busy, problem, run, errorOf: (name: string) => (fields[name] ? t(fields[name]) : undefined) };
}
