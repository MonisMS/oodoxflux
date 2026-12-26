"use client";
import { useQueryClient } from "@tanstack/react-query";
import { CircleAlert, CircleCheck, CloudOff, CloudUpload, LogIn } from "lucide-react";
import Link from "next/link";
import { useEffect, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { connect, useOutbox, watch } from "@/lib/offline/store";

/** Tells the operator, on every screen, if their work has reached the office or is still on the phone. */
export function OfflineBar({ userId }: { userId: number }) {
  const { t } = useTranslation();
  const queries = useQueryClient();
  const { entries, offline, signIn, sending, allSent } = useOutbox();
  useEffect(() => {
    void connect(userId, queries);
    return watch();
  }, [userId, queries]);

  const count = entries.length;
  const refused = entries.find((entry) => entry.refused);
  let look = "bg-gold-50 text-gold-700 border-gold";
  let text: ReactNode = null;
  if (signIn)
    text = (
      <>
        <LogIn aria-hidden className="size-5 shrink-0" />
        <span className="flex-1">{count > 0 ? t("offline.signInCount", { count }) : t("offline.signIn")}</span>
        {/* A full page load, so the login page asks the server and not this screen's memory. */}
        <a href="/login" className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">{t("auth.signIn")}</a>
      </>
    );
  else if (refused) {
    look = "bg-danger-50 text-danger border-danger";
    text = (
      <>
        <CircleAlert aria-hidden className="size-5 shrink-0" />
        <span className="flex-1">{t("offline.refused", { step: t(`offline.step.${refused.action}`), name: refused.farmerName })}</span>
        <Link href={`/op/jobs/${refused.jobId}`} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">{t("offline.fix")}</Link>
      </>
    );
  } else if (sending) text = <><CloudUpload aria-hidden className="size-5 shrink-0" /><span>{t("offline.sending", { count })}</span></>;
  else if (count > 0) text = <><CloudOff aria-hidden className="size-5 shrink-0" /><span>{t("offline.waiting", { count })}</span></>;
  else if (offline) text = <><CloudOff aria-hidden className="size-5 shrink-0" /><span>{t("offline.none")}</span></>;
  else if (allSent) {
    look = "bg-brand-50 text-brand-800 border-brand-600";
    text = <><CircleCheck aria-hidden className="size-5 shrink-0" /><span>{t("offline.sent")}</span></>;
  }
  return (
    <div role="status" className="mx-auto max-w-xl lg:max-w-none">
      {text && <p className={`mb-5 flex items-center gap-3 rounded-r-lg border-l-2 px-4 py-3 text-[1.0625rem] font-medium ${look}`}>{text}</p>}
    </div>
  );
}
