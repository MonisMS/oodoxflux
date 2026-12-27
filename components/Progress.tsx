"use client";
import { Check, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { PROGRESS } from "@/shared/schemas/portal";

/** The six steps from asking to paying, with a tick on each one that is done. The next one stands out. */
export function Progress({ steps, stopped = false, working = false }: { steps: number; stopped?: boolean; working?: boolean }) {
  const { t } = useTranslation();
  return (
    <ol className="progress">
      {PROGRESS.map((step, index) => {
        const state = index < steps ? "done" : index > steps ? "later" : stopped ? "stopped" : "now";
        return (
          <li key={step} data-state={state} aria-current={state === "now" ? "step" : undefined}>
            <span aria-hidden>{state === "done" ? <Check size={16} strokeWidth={3} /> : state === "stopped" ? <X size={16} strokeWidth={3} /> : index + 1}</span>
            <span>{t(working && state === "now" ? "progress.working" : `progress.${step}`)}{state === "done" && <span className="sr-only"> ({t("progress.done")})</span>}</span>
          </li>
        );
      })}
    </ol>
  );
}
