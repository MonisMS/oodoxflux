"use client";
import { VillageMap } from "../VillageMap";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import type { VillageItem } from "@/shared/schemas/farmers";
import type { RainfallLogItem, VillageRainSummary } from "@/shared/schemas/rain";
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

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBanner("");
    setFields({});
    if (!villageId) {
      setFields({ villageId: t("farmers.chooseVillage") });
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
      if (!(err instanceof ApiError)) throw err;
      setError(err.status === 0 ? t("errors.noConnection") : t(`api.${err.code}`, err.message));
      setFields(err.fields);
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
            {fields.villageId && <span className="mt-1 block text-xs text-danger">{fields.villageId}</span>}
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
            {fields.rainedOn && <span className="mt-1 block text-xs text-danger">{fields.rainedOn}</span>}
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
            {fields.mm && <span className="mt-1 block text-xs text-danger">{fields.mm}</span>}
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
                    {t("rain.lastEntry", { date: v.lastRainedOn, mm: v.lastMm ?? 0 })}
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
                  {villageLabel({ name: log.villageName, nameHi: log.villageNameHi }, i18n.language)} · {log.rainedOn}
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
