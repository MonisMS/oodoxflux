import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { z } from "zod";
import { ApiError, call } from "@/lib/api-client";
import type { Job } from "@/shared/schemas/jobs";
import { useProblemText } from "../../parts";

/**
 * Sends one action for a job and shows the job that comes back. If it fails, the form stays filled in, so the
 * operator can press the button again: the server saves a repeated action only once.
 */
export function useJobAction(id: number) {
  const { t } = useTranslation();
  const problemText = useProblemText();
  const queries = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});

  async function run(send: () => Promise<Job>): Promise<boolean> {
    setProblem("");
    setFields({});
    setBusy(true);
    try {
      queries.setQueryData(["job", id], await send());
      return true;
    } catch (error) {
      setProblem(problemText(error));
      if (error instanceof ApiError) setFields(error.fields);
      return false;
    } finally {
      setBusy(false);
    }
  }
  /** Checks the form with the same rules as the server, then sends it. */
  async function submit(action: string, schema: z.ZodType, input: unknown): Promise<boolean> {
    const checked = schema.safeParse(input);
    if (!checked.success) {
      setProblem("");
      setFields(Object.fromEntries(checked.error.issues.map((issue) => [issue.path.join("."), issue.message])));
      return false;
    }
    return run(() => call<Job>(`/api/jobs/${id}/${action}`, { body: checked.data }));
  }
  const errorOf = (name: string) => (fields[name] ? t(fields[name]) : undefined);
  return { busy, problem, errorOf, run, submit };
}
