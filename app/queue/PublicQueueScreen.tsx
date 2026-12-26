"use client";
import Link from "next/link";
import { Search } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge, Empty, Notice, PageHeader, Tabs, Paged } from "@/components/kit";
import { LanguageToggle, quiet } from "@/components/LanguageToggle";
import { Logo } from "@/components/Logo";
import { CalendarDate } from "@/components/CalendarDate";
import { When } from "@/components/When";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import type { PublicQueueData, PublicQueueEntry } from "@/shared/schemas/public-queue";

export function PublicQueueScreen({ initialData, initialFind }: { initialData: PublicQueueData; initialFind: string }) {
  const { t, i18n } = useTranslation();
  const [data, setData] = useState(initialData);
  const [find, setFind] = useState(initialFind);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function selectFilter(key: string) {
    if (loading) return;
    setLoading(true);
    setError("");
    try {
      const next = await call<PublicQueueData>(`/api/public/queue?filter=${encodeURIComponent(key)}`);
      setData(next);
      const url = new URL(window.location.href);
      url.searchParams.set("filter", key);
      window.history.replaceState(null, "", url.toString());
    } catch (err) {
      if (err instanceof ApiError) setError(err.status === 0 ? t("errors.noConnection") : t(`api.${err.code}`, err.message));
    } finally {
      setLoading(false);
    }
  }

  const hindi = i18n.language === "hi";
  const village = (entry: PublicQueueEntry) => (hindi && entry.villageNameHi) || entry.villageName;
  // "361", "0361" and "DHR-0361" all find the same booking. Anything else is a village.
  const wanted = find.trim().toLowerCase();
  const number = /^(?:dhr)?[\s-]*0*(\d+)$/.exec(wanted)?.[1];
  const shown = !wanted ? data.entries : data.entries.filter((entry) => number
    ? entry.bookingCode.replace(/^DHR-0*/, "") === number
    : [entry.bookingCode, entry.villageName, entry.villageNameHi ?? ""].some((text) => text.toLowerCase().includes(wanted)));
  return (
    <div className="overflow-x-clip">
      <header className="bar py-2.5">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-4">
          <Logo />
          <div className="flex shrink-0 items-center">
            <LanguageToggle />
            <Link href="/login" className={quiet}>{t("auth.signIn")}</Link>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 pt-6 pb-16 [--side:max(1rem,calc(50vw-31rem))] [--top:1.5rem]">
        <PageHeader title={t("publicQueue.title")} note={t("publicQueue.subtitle")} />
        <div className="mt-4 mb-2" aria-busy={loading}>
          <Tabs
            label={t("publicQueue.filterLabel")}
            value={data.activeFilter}
            items={data.filters.map((f) => ({ value: f.key, label: (hindi && f.labelHi) || f.label }))}
            onSelect={(key) => void selectFilter(key)}
          />
        </div>
        {data.entries.length > 0 && (
          <label className="relative my-4 block max-w-md">
            <span className="sr-only">{t("publicQueue.find")}</span>
            <Search aria-hidden size={18} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
            <input type="search" value={find} maxLength={40} autoComplete="off" placeholder={t("publicQueue.find")} onChange={(event) => setFind(event.target.value)} className={`${ui.input} min-h-12! pl-10!`} />
          </label>
        )}
        {error && <div className="my-4"><Notice tone="bad" role="alert">{error}</Notice></div>}
        {loading ? (
          <p className="py-6 text-muted">{t("auth.wait")}</p>
        ) : data.entries.length === 0 ? (
          <div className="mt-6"><Empty>{t("publicQueue.empty")}</Empty></div>
        ) : shown.length === 0 ? (
          <div role="status"><Empty>{t("publicQueue.notHere")}</Empty></div>
        ) : (
          <Paged key={`${data.activeFilter} ${wanted}`} rows={shown} size={8}>{(page) => (
            <table className="data">
              <thead>
                <tr>
                  <th className="w-20">{t("publicQueue.number")}</th>
                  <th>{t("board.open")}</th>
                  <th>{t("farmers.village")}</th>
                  <th>{t("publicQueue.day")}</th>
                  <th>{t("home.state")}</th>
                </tr>
              </thead>
              <tbody>
                {page.map((entry) => (
                  <tr key={entry.bookingCode} className="max-md:grid-cols-[2.5rem_minmax(0,1fr)]! max-md:gap-x-2! max-md:[&>td+td]:col-start-2!">
                    <td className="font-semibold">{entry.position === null ? <span aria-hidden="true" className="text-brand-700">✓</span> : entry.position}</td>
                    <td className="text-ink! max-md:row-start-1 max-md:text-base!"><span className="font-medium">{entry.bookingCode}</span><span className="md:hidden">, {village(entry)}</span></td>
                    <td className="wide-only">{village(entry)}</td>
                    <td className="max-md:text-sm"><span className="md:hidden">{t(entry.scheduledAt ? "publicQueue.comes" : "publicQueue.wanted")} </span>{entry.scheduledAt ? <When at={entry.scheduledAt} /> : entry.preferredDate && <CalendarDate day={entry.preferredDate} />}</td>
                    <td className="max-md:pt-1!">
                      <Badge tone={entry.status === "scheduled" ? "good" : "neutral"}>
                        {entry.reason === "waiting_for_rain" ? t("publicQueue.reasons.waiting_for_rain", { mm: entry.rainMm ?? 0 }) : t(`publicQueue.reasons.${entry.reason}`)}
                      </Badge>
                      {entry.movedUp && <span className="mt-1 block text-sm text-gold-700">{t("publicQueue.movedUp")}{entry.movedUpReason ? `: ${entry.movedUpReason}` : ""}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}</Paged>
        )}
        <p className="mt-6 max-w-2xl text-sm text-muted">{t("publicQueue.privacyNote")} {t("publicQueue.updated")} <When at={data.updatedAt} />.</p>
      </main>
    </div>
  );
}
