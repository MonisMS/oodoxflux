"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Notice } from "@/components/kit";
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

  if (times.length === 0 && !problem) return null;
  return (
    <div className="grid gap-4">
      {problem && <Notice tone="bad" role="alert">{problem}</Notice>}
      {times.map((time) => time.answer !== "waiting" ? (
        <Notice key={time.id} tone={time.answer === "accepted" ? "good" : "warn"} role="status">
          <span><strong className="font-semibold">{(i18n.language === "hi" && time.serviceNameHi) || time.serviceName}{time.answer === "accepted" && <>, <When at={time.newStartsAt} /></>}.</strong> {t(time.answer === "accepted" ? "link.saidOk" : "link.saidOther")}</span>
        </Notice>
      ) : (
        <section key={time.id} className={`${ui.card} p-4 text-base sm:p-5`}>
          <h2>{t("link.newTime")}</h2>
          <p className="mt-0.5 text-muted">{[(i18n.language === "hi" && time.serviceNameHi) || time.serviceName, time.field].filter(Boolean).join(", ")}</p>
          <p className="mt-3">{t(`link.why.${time.cause}`)}</p>
          <p className="mt-3 text-muted">{t("link.before")}: <s><When at={time.oldStartsAt} /></s></p>
          <p className="mt-1 text-xl font-semibold">{t("link.now")}: <When at={time.newStartsAt} /></p>
            <p className="saved-only mt-4 font-medium">{t("saved.answer")}</p>
            <div className="live-only mt-5 grid gap-2 sm:grid-cols-2">
              <button type="button" className={`${ui.primary} min-h-13! text-[1.0625rem]!`} disabled={busy} onClick={() => send(time.id, "accepted")}>{t("link.ok")}</button>
              <button type="button" className={`${ui.secondary} min-h-13! text-[1.0625rem]!`} disabled={busy} onClick={() => send(time.id, "another_time")}>{t("link.other")}</button>
            </div>
        </section>
      ))}
    </div>
  );
}
