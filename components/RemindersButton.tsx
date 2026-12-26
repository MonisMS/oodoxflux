"use client";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { useAction } from "@/lib/use-action";
import type { RemindersDone } from "@/shared/schemas/reminders";

/** Adds today's reminders to the Messages list. The same job runs by itself every morning. */
export function RemindersButton() {
  const { t } = useTranslation();
  const queries = useQueryClient();
  const { busy, problem, run } = useAction("messages");
  const [done, setDone] = useState<RemindersDone | null>(null);
  const send = () => {
    setDone(null);
    void run(() => call<RemindersDone>("/api/reminders", { method: "POST" }), (result) => {
      setDone(result);
      void queries.invalidateQueries({ queryKey: ["khata"] });
    });
  };
  return (
    <section className={`${ui.card} flex flex-wrap items-center justify-between gap-3 p-4 sm:p-6`}>
      <div>
        <h2 className="text-lg font-bold">{t("reminders.title")}</h2>
        <p className="text-sm text-muted">{t("reminders.help")}</p>
        <div role="status">
          {done && <p className="mt-2 font-semibold">{done.bills + done.tools === 0 && done.failed === 0 ? t("reminders.none") : t("reminders.done", { bills: done.bills, tools: done.tools })}</p>}
          {done && done.failed > 0 && <p className="mt-2 text-sm text-danger">{t("reminders.failed", { count: done.failed })}</p>}
        </div>
        {problem && <p role="alert" className="mt-2 text-sm text-danger">{problem}</p>}
      </div>
      <button type="button" className={ui.primary} disabled={busy} onClick={send}>{busy ? t("auth.wait") : t("reminders.send")}</button>
    </section>
  );
}
