"use client";
import Link from "next/link";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { LanguageToggle } from "@/components/LanguageToggle";
import { Logo } from "@/components/Logo";
import { CalendarDate } from "@/components/CalendarDate";
import { When } from "@/components/When";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import type { PublicQueueData } from "@/shared/schemas/public-queue";

export function PublicQueueScreen({ initialData }: { initialData: PublicQueueData }) {
  const { t, i18n } = useTranslation();
  const [data, setData] = useState(initialData);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function selectFilter(key: string) {
    setLoading(true);
    setError("");
    try {
      const next = await call<PublicQueueData>(`/api/public/queue?filter=${encodeURIComponent(key)}`);
      setData(next);
      const url = new URL(window.location.href);
      url.searchParams.set("filter", key);
      window.history.replaceState(null, "", url.toString());
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.status === 0 ? t("errors.noConnection") : t(`api.${err.code}`, err.message));
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto max-w-3xl space-y-5 p-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <Logo/><LanguageToggle/>
      </header>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-brand-800 p-5 text-white">
        <div className="flex-1"><h1 className="text-2xl font-bold">{t("publicQueue.title")}</h1>
        <p className="text-sm">{t("publicQueue.subtitle")}</p></div>
        <Link href="/login" className={ui.secondary}>{t("auth.signIn")}</Link>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="group" aria-label={t("publicQueue.filterLabel")}>
        {data.filters.map((f) => (
          <button
            key={f.key}
            type="button"
            disabled={loading}
            aria-pressed={data.activeFilter === f.key}
            onClick={() => void selectFilter(f.key)}
            className={(data.activeFilter === f.key ? ui.primary : ui.secondary)+" px-2! py-2 text-sm"}
          >
            {(i18n.language === "hi" && f.labelHi) || f.label}
          </button>
        ))}
      </div>

      {error && (
        <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger">
          {error}
        </p>
      )}

      <p className="text-xs text-muted">
        {t("publicQueue.privacyNote")}
        {data.updatedAt && (
          <> · <When at={data.updatedAt} /></>
        )}
      </p>

      {loading ? (
        <p className="text-sm text-muted">{t("auth.wait")}</p>
      ) : data.entries.length === 0 ? (
        <p className={`${ui.card} p-6 text-center text-muted`}>{t("publicQueue.empty")}</p>
      ) : (
        <ol className="space-y-3">
          {data.entries.map((entry) => (
            <li key={entry.bookingCode} className={`${ui.card} flex flex-wrap items-center justify-between gap-3 p-4`}>
              <div className="flex items-center gap-3">
                <span
                  className={
                    entry.position === null
                      ? "flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-line bg-canvas text-base font-bold text-brand-800"
                      : "flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-100 text-base font-bold text-brand-800"
                  }
                >
                  {entry.position === null ? <span aria-hidden="true">✓</span> : entry.position}
                </span>
                <div>
                  <p className="font-semibold">
                    {entry.bookingCode} ·{" "}
                    {(i18n.language === "hi" && entry.villageNameHi) || entry.villageName}
                  </p>
                  <p className="text-sm text-muted">
                    {entry.scheduledAt ? <When at={entry.scheduledAt} /> : entry.preferredDate && <CalendarDate day={entry.preferredDate}/>}
                  </p>
                  {entry.movedUp && (
                    <p className="mt-1 inline-block rounded-lg bg-gold-50 px-2 py-0.5 text-xs font-medium text-gold-700">
                      {t("publicQueue.movedUp")}
                      {entry.movedUpReason ? `: ${entry.movedUpReason}` : ""}
                    </p>
                  )}
                </div>
              </div>
              <span
                className={
                  entry.status === "scheduled"
                    ? "rounded-full bg-brand-100 px-3 py-1 text-xs font-semibold text-brand-800"
                    : "rounded-full bg-canvas px-3 py-1 text-xs font-semibold text-ink border border-line"
                }
              >
                {entry.reason === "waiting_for_rain"
                  ? t("publicQueue.reasons.waiting_for_rain", { mm: entry.rainMm ?? 0 })
                  : t(`publicQueue.reasons.${entry.reason}`)}
              </span>
            </li>
          ))}
        </ol>
      )}
    </main>
  );
}
