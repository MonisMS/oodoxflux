"use client";
import { CalendarClock } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { When } from "@/components/When";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import type { Answer, NewTime } from "@/shared/schemas/replan";

/** New times after rain, a breakdown or leave, with the two answers. The first answer counts. */
export function NewTimes({ token, times }: { token: string; times: NewTime[] }) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function send(id: number, answer: Answer) {
    setBusy(true);
    setProblem("");
    try {
      await call(`/api/f/${token}/new-times/${id}`, { body: { answer } });
      router.refresh();
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      setProblem(error.status === 0 ? t("errors.noConnection") : t(`api.${error.code}`, error.message));
      if (error.code === "TIME_CHANGED") router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {problem && <p role="alert" className="mb-4 rounded-xl bg-danger-50 p-3 text-danger">{problem}</p>}
      {times.map((time) => (
        <section key={time.id} className={`${ui.card} mb-4 border-amber-200 bg-gold-50! p-5`}>
          <h2 className="flex items-center gap-2 text-xl font-bold"><CalendarClock/>{t("link.newTime")}</h2>
          <p className="mt-1 text-muted">{[(i18n.language === "hi" && time.serviceNameHi) || time.serviceName, time.field].filter(Boolean).join(", ")}</p>
          <p className="mt-3">{t(`link.why.${time.cause}`)}</p>
          <p className="mt-3 text-muted">{t("link.before")}: <s><When at={time.oldStartsAt} /></s></p>
          {time.answer !== "another_time" && <p className="mt-1 text-xl font-bold text-brand-700">{t("link.now")}: <When at={time.newStartsAt} /></p>}
          {time.answer === "waiting" ? (
            <>
            <p className="saved-only mt-4 font-medium">{t("saved.answer")}</p>
            <div className="live-only mt-5 grid sm:grid-cols-2 gap-3">
              <button type="button" className={`${ui.primary} min-h-14 text-lg`} disabled={busy} onClick={() => send(time.id, "accepted")}>{t("link.ok")}</button>
              <button type="button" className={`${ui.secondary} min-h-14 text-lg`} disabled={busy} onClick={() => send(time.id, "another_time")}>{t("link.other")}</button>
            </div>
            </>
          ) : (
            <p role="status" className="mt-4 rounded-xl bg-brand-50 p-3 font-medium">{t(time.answer === "accepted" ? "link.saidOk" : "link.saidOther")}</p>
          )}
        </section>
      ))}
    </>
  );
}
