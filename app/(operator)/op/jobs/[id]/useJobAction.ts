import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { z } from "zod";
import { ApiError } from "@/lib/api-client";
import type { Action } from "@/lib/offline/project";
import { perform } from "@/lib/offline/store";
import type { Job } from "@/shared/schemas/jobs";
import { useProblemText } from "../../parts";

/**
 * Does one action for a job. Without signal it is saved on the phone and sent later. If it is refused, the form stays
 * filled in, so the operator can press the button again: the server saves a repeated action only once.
 */
export function useJobAction(job: Pick<Job, "id" | "farmerName">) {
  const { t } = useTranslation();
  const problemText = useProblemText();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});

  async function run(action: Action, body?: unknown, photo?: () => Promise<Blob>): Promise<boolean> {
    setProblem("");
    setFields({});
    setBusy(true);
    try {
      await perform({ job, action, body, photo: await photo?.() });
      return true;
    } catch (error) {
      setProblem(problemText(error));
      if (error instanceof ApiError) setFields(error.fields);
      return false;
    } finally {
      setBusy(false);
    }
  }
  /** Checks the form with the same rules as the server, then does it. */
  async function submit(action: Action, schema: z.ZodType, input: unknown): Promise<boolean> {
    const checked = schema.safeParse(input);
    if (!checked.success) {
      setProblem("");
      setFields(Object.fromEntries(checked.error.issues.map((issue) => [issue.path.join("."), issue.message])));
      return false;
    }
    return run(action, checked.data);
  }
  const errorOf = (name: string) => (fields[name] ? t(fields[name]) : undefined);
  return { busy, problem, errorOf, run, submit };
}
