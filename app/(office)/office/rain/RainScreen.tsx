"use client";
import { VillageMap } from "../VillageMap";
import { useQuery } from "@tanstack/react-query";
import { CloudDownload } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { dateText, fromIndia } from "@/shared/dates";
import type { VillageItem } from "@/shared/schemas/farmers";
import type { RainfallLogItem, RainFetched, VillageForecast, VillageRainSummary } from "@/shared/schemas/rain";
import { VillagePicker, villageLabel } from "../farmers/VillagePicker";

export function RainScreen({
  initialVillages,
  initialRecent,
  villageOptions,
  today,
}: {
  initialVillages: VillageRainSummary[];
  initialRecent: RainfallLogItem[];
  villageOptions: VillageItem[];
  today: string;
}) {
  const { t, i18n } = useTranslation();
  const [summaries, setSummaries] = useState(initialVillages);
  const [recent, setRecent] = useState(initialRecent);
  const [villageId, setVillageId] = useState<number | "">(villageOptions[0]?.id ?? "");
  const [rainedOn, setRainedOn] = useState(today);
  const [mm, setMm] = useState("");
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState("");
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});

  const forecast = useQuery({ queryKey: ["rain", "forecast"], queryFn: () => call<VillageForecast[]>("/api/rain/forecast"), staleTime: 3_600_000, retry: false });
  const short = (day: string) => dateText(fromIndia(day, 12), i18n.language);
  const problemText = (err: unknown) => {
    if (!(err instanceof ApiError)) throw err;
    return err.status === 0 ? t("errors.noConnection") : t(`api.${err.code}`, err.message);
  };

  async function getRain() {
    setError("");
    setBanner("");
    setFields({});
    setBusy(true);
    try {
      const { saved } = await call<RainFetched>("/api/rain/fetch", { method: "POST" });
      const now = await call<{ villages: VillageRainSummary[]; recent: RainfallLogItem[] }>("/api/rain");
      setSummaries(now.villages);
      setRecent(now.recent);
      setBanner(saved === 0 ? t("rain.auto.same") : t("rain.auto.saved", { count: saved }));
    } catch (err) {
      setError(problemText(err));
    } finally {
      setBusy(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBanner("");
    setFields({});
    if (!villageId) {
      setFields({ villageId: "farmers.chooseVillage" });
      return;
    }
    setBusy(true);
    try {
      const res = await call<{
        updated: boolean;
        totalMm: number;
        villages: VillageRainSummary[];
        recent: RainfallLogItem[];
      }>("/api/rain", {
        body: { villageId, rainedOn, mm },
      });
      setSummaries(res.villages);
      setRecent(res.recent);
      setMm("");
      setBanner(res.updated ? t("rain.updated") : t("rain.saved"));
    } catch (err) {
      setError(problemText(err));
      setFields((err as ApiError).fields);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("menu.rain")}</h1>
        <p className="text-sm text-muted">
          {t("rain.intro")}{" "}
          <Link href="/office/replan" className="font-medium text-brand-700 underline">
            {t("rain.tooWetLink")}
          </Link>
        </p>
      </div>

      {banner && (
        <p role="status" className="rounded-xl bg-brand-50 p-3 text-sm font-medium text-brand-800">
          {banner}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger">
          {error}
        </p>
      )}

      <section className={`${ui.card} flex flex-wrap items-center justify-between gap-3 p-5`}>
        <div className="min-w-60 flex-1">
          <h2 className="text-lg font-semibold">{t("rain.auto.title")}</h2>
          <p className="text-sm text-muted">
            {t("rain.auto.help")} <a href="https://open-meteo.com/" target="_blank" rel="noreferrer" className="underline">{t("rain.auto.credit")}</a>
          </p>
          {forecast.isError && <p className="mt-1 text-sm text-gold-700">{t("rain.auto.noForecast")}</p>}
        </div>
        <button type="button" className={ui.primary} disabled={busy} onClick={() => void getRain()}><CloudDownload aria-hidden className="size-5" /> {t(busy ? "auth.wait" : "rain.auto.button")}</button>
      </section>

      <form onSubmit={submit} className={`${ui.card} space-y-4 p-5`} noValidate>
        <h2 className="text-lg font-semibold">{t("rain.logTitle")}</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="text-sm font-medium">
            <label htmlFor="rain-village" className="mb-1 block">
              {t("farmers.village")}
            </label>
            <VillagePicker
              id="rain-village"
              villages={villageOptions}
              value={villageId}
              onChange={setVillageId}
              invalid={Boolean(fields.villageId)}
            />
            {fields.villageId && <span className="mt-1 block text-xs text-danger">{t(fields.villageId)}</span>}
          </div>
          <label className="block text-sm font-medium">
            <span className="mb-1 block">{t("rain.date")}</span>
            <input
              type="date"
              value={rainedOn}
              aria-invalid={Boolean(fields.rainedOn)}
              onChange={(e) => setRainedOn(e.target.value)}
              className={ui.input}
            />
            {fields.rainedOn && <span className="mt-1 block text-xs text-danger">{t(fields.rainedOn)}</span>}
          </label>
          <label className="block text-sm font-medium">
            <span className="mb-1 block">{t("rain.mm")}</span>
            <input
              type="text"
              inputMode="decimal"
              value={mm}
              placeholder="25"
              aria-invalid={Boolean(fields.mm)}
              onChange={(e) => setMm(e.target.value)}
              className={ui.input}
            />
            {fields.mm && <span className="mt-1 block text-xs text-danger">{t(fields.mm)}</span>}
          </label>
        </div>
        <button type="submit" disabled={busy} className={ui.primary}>
          {busy ? t("auth.wait") : t("rain.save")}
        </button>
      </form>

      <section className="space-y-3">
        <VillageMap villages={summaries}/>
        <h2 className="mt-5 text-xl font-bold">{t("rain.progressTitle")}</h2>
        <ul className="grid gap-3 sm:grid-cols-2">
          {summaries.map((v) => {
            const ahead = forecast.data?.find((f) => f.villageId === v.villageId)?.days ?? [];
            const pct = Math.min(100, Math.round((v.totalMm / v.targetMm) * 100));
            return (
              <li key={v.villageId} className={`${ui.card} space-y-2 p-4`}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">
                      {villageLabel({ name: v.villageName, nameHi: v.villageNameHi }, i18n.language)}
                    </p>
                    <p className="text-xs text-muted">{v.districtName}</p>
                  </div>
                  <span
                    className={
                      v.readyForSowing
                        ? "rounded-full bg-brand-100 px-3 py-1 text-xs font-semibold text-brand-800"
                        : "rounded-full bg-gold-50 px-3 py-1 text-xs font-semibold text-gold-700"
                    }
                  >
                    {v.readyForSowing ? t("rain.ready") : t("rain.waiting")}
                  </span>
                </div>
                <p className="text-sm font-medium">
                  {t("rain.ofTarget", { total: v.totalMm, target: v.targetMm })}
                </p>
                <div className="h-3 w-full overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                  <div
                    className={v.readyForSowing ? "h-full bg-brand-600 transition-all" : "h-full bg-gold transition-all"}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                {v.lastRainedOn && (
                  <p className="text-xs text-muted">
                    {t("rain.lastEntry", { date: short(v.lastRainedOn), mm: v.lastMm ?? 0 })}
                  </p>
                )}
                {v.estimatedMm > 0 && <p className="text-xs text-muted">{t("rain.auto.part", { mm: v.estimatedMm })}</p>}
                {ahead.length > 0 && (
                  <p className="text-sm">
                    <span className="text-muted">{t("rain.auto.ahead")}</span> {ahead.map(({ day, mm: rain }) => `${short(day)}: ${rain} mm`).join(" · ")}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-bold">{t("rain.recentTitle")}</h2>
        {recent.length === 0 ? (
          <p className={`${ui.card} p-4 text-sm text-muted`}>{t("rain.noLogs")}</p>
        ) : (
          <ul className="space-y-2">
            {recent.map((log) => (
              <li
                key={`${log.villageId}-${log.rainedOn}`}
                className={`${ui.card} flex flex-wrap items-center justify-between gap-2 p-3`}
              >
                <span className="font-medium">
                  {villageLabel({ name: log.villageName, nameHi: log.villageNameHi }, i18n.language)} · {short(log.rainedOn)}
                  {log.estimate && <span className="ml-2 rounded-full bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700">{t("rain.auto.estimate")}</span>}
                </span>
                <div className="flex items-center gap-3">
                  <span className="font-semibold text-brand-800">{log.mm} mm</span>
                  <button
                    type="button"
                    className={ui.secondary}
                    onClick={() => {
                      setError("");
                      setBanner("");
                      setFields({});
                      setVillageId(log.villageId);
                      setRainedOn(log.rainedOn);
                      setMm(String(log.mm));
                    }}
                  >
                    {t("rain.edit")}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
