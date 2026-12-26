"use client";
import { useQuery } from "@tanstack/react-query";
import { CloudDownload, Plus } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Badge, Empty, Notice, PageHeader, Section, Sheet, Paged, Tabs } from "@/components/kit";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { useUrlTab } from "@/lib/useUrlTab";
import type { VillageItem } from "@/shared/schemas/farmers";
import type { RainfallLogItem, RainFetched, SowingVillage, VillageForecast, VillageRainSummary } from "@/shared/schemas/rain";
import { VillagePicker, villageLabel } from "../farmers/VillagePicker";
import { Day } from "../khata/parts";
import { VillageMap } from "../VillageMap";
import { WhatIf } from "./WhatIf";

export function RainScreen({
  initialVillages,
  initialRecent,
  villageOptions,
  sowing,
  today,
}: {
  initialVillages: VillageRainSummary[];
  initialRecent: RainfallLogItem[];
  villageOptions: VillageItem[];
  sowing: SowingVillage[];
  today: string;
}) {
  const { t, i18n } = useTranslation();
  const [tab, setTab] = useUrlTab("show", ["villages", "whatif", "entries"], "villages");
  const [summaries, setSummaries] = useState(initialVillages);
  // Villages still waiting for rain first, the nearest to sowing on top. Those with enough rain come after.
  const rows = summaries.toSorted((a, b) => Number(a.readyForSowing) - Number(b.readyForSowing) || b.totalMm / b.targetMm - a.totalMm / a.targetMm);
  const [recent, setRecent] = useState(initialRecent);
  const [villageId, setVillageId] = useState<number | "">(villageOptions[0]?.id ?? "");
  const [rainedOn, setRainedOn] = useState(today);
  const [mm, setMm] = useState("");
  // The sheet: a new entry, or one from the recent list.
  const [form, setForm] = useState<"new" | "edit" | null>(null);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState("");
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});

  const forecast = useQuery({ queryKey: ["rain", "forecast"], queryFn: () => call<VillageForecast[]>("/api/rain/forecast"), staleTime: 3_600_000, retry: false });
  const [fetchProblem, setFetchProblem] = useState("");
  const problemText = (err: ApiError) => (err.status === 0 ? t("errors.noConnection") : t(`api.${err.code}`, err.message));

  async function getRain() {
    setFetchProblem("");
    setBanner("");
    setBusy(true);
    try {
      const { saved } = await call<RainFetched>("/api/rain/fetch", { method: "POST" });
      const now = await call<{ villages: VillageRainSummary[]; recent: RainfallLogItem[] }>("/api/rain");
      setSummaries(now.villages);
      setRecent(now.recent);
      setBanner(saved === 0 ? t("rain.auto.same") : t("rain.auto.saved", { count: saved }));
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      setFetchProblem(problemText(err));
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
      // It stays open for the next village, but a corrected entry is finished.
      if (form === "edit") setForm(null);
      setBanner(res.updated ? t("rain.updated") : t("rain.saved"));
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      setError(problemText(err));
      setFields(err.fields);
    } finally {
      setBusy(false);
    }
  }

  function open(entry?: RainfallLogItem) {
    setError("");
    setBanner("");
    setFields({});
    if (entry) {
      setVillageId(entry.villageId);
      setRainedOn(entry.rainedOn);
    } else setRainedOn(today);
    setMm(entry ? String(entry.mm) : "");
    setForm(entry ? "edit" : "new");
  }
  const village = (v: { villageName: string; villageNameHi: string | null }) => villageLabel({ name: v.villageName, nameHi: v.villageNameHi }, i18n.language);
  const saved = banner && <Notice tone="good" role="status">{banner}</Notice>;

  return (
    <div className="grid gap-8">
      <PageHeader
        title={t("menu.rain")}
        note={
          <>
            {t("rain.intro")}{" "}
            <Link href="/office/replan" className="font-medium text-brand-700 underline underline-offset-2">
              {t("rain.tooWetLink")}
            </Link>
          </>
        }
        actions={
          <button type="button" className={ui.primary} onClick={() => open()}>
            <Plus size={17} aria-hidden /> {t("rain.logTitle")}
          </button>
        }
      />
      {form === null && saved}

      <Sheet title={t("rain.logTitle")} open={form !== null} onClose={() => setForm(null)}>
        <form onSubmit={submit} className="grid gap-4" noValidate>
          {saved}
          {error && (
            <p role="alert" className="rounded-lg bg-danger-50 p-3 text-sm text-danger">
              {error}
            </p>
          )}
          <div className="text-sm font-medium">
            <label htmlFor="rain-village" className="mb-1.5 block">
              {t("farmers.village")}
            </label>
            <VillagePicker
              id="rain-village"
              villages={villageOptions}
              value={villageId}
              onChange={setVillageId}
              invalid={Boolean(fields.villageId)}
            />
            {fields.villageId && <span className="mt-1 block text-danger">{t(fields.villageId)}</span>}
          </div>
          <label className="block text-sm font-medium">
            <span className="mb-1.5 block">{t("rain.date")}</span>
            <input name="rainedOn"
              type="date"
              value={rainedOn}
              aria-invalid={Boolean(fields.rainedOn)}
              onChange={(e) => setRainedOn(e.target.value)}
              className={ui.input}
            />
            {fields.rainedOn && <span className="mt-1 block text-danger">{t(fields.rainedOn)}</span>}
          </label>
          <label className="block text-sm font-medium">
            <span className="mb-1.5 block">{t("rain.mm")}</span>
            <input name="mm" autoComplete="off"
              type="text"
              inputMode="decimal"
              value={mm}
              placeholder="25"
              aria-invalid={Boolean(fields.mm)}
              onChange={(e) => setMm(e.target.value)}
              className={ui.input}
            />
            {fields.mm && <span className="mt-1 block text-danger">{t(fields.mm)}</span>}
          </label>
          <div className="mt-1 flex gap-2 border-t border-line pt-5">
            <button type="submit" disabled={busy} className={ui.primary}>
              {busy ? t("auth.wait") : t("rain.save")}
            </button>
            <button type="button" className={ui.secondary} onClick={() => setForm(null)}>
              {t("design.close")}
            </button>
          </div>
        </form>
      </Sheet>

      <Tabs label={t("menu.rain")} value={tab} onSelect={setTab} items={[
        { value: "villages", label: t("rain.tab.villages") },
        { value: "whatif", label: t("rain.tab.whatIf") },
        { value: "entries", label: t("rain.recentTitle"), count: recent.length },
      ]} />

      {/* Hidden, not removed: a plan already worked out stays while staff look at another tab. */}
      <div hidden={tab !== "whatif"}><WhatIf villages={sowing} today={today} /></div>

      {tab === "villages" && (
        <>
          {forecast.isError && <Notice tone="warn">{t("rain.auto.noForecast")}</Notice>}
          <VillageMap villages={summaries} forecast={forecast.data} />
        <Section title={t("rain.progressTitle")}>
          <Paged rows={rows} size={8}>{(page) => (
            <table className="data">
              <thead>
                <tr>
                  <th>{t("farmers.village")}</th>
                  <th>{t("design.rain")}</th>
                  <th>{t("rain.last")}</th>
                  <th className="num">{t("home.state")}</th>
                </tr>
              </thead>
              <tbody>
                {page.map((v) => {
                  const pct = Math.min(100, Math.round((v.totalMm / v.targetMm) * 100));
                  const ahead = forecast.data?.find((each) => each.villageId === v.villageId)?.days ?? [];
                  const waiting = sowing.find((each) => each.villageId === v.villageId)?.waiting ?? 0;
                  return (
                    <tr key={v.villageId}>
                      <td>
                        <span className="block font-medium">{village(v)}</span>
                        <span className="block text-sm text-muted">{v.districtName}{waiting > 0 && <> · {t("rain.farmersWaiting", { count: waiting })}</>}</span>
                      </td>
                      <td>
                        <span className="flex items-center gap-3">
                          <span className="h-1.5 w-28 overflow-hidden rounded-full bg-line" role="progressbar" aria-label={village(v)} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                            <span className={`block h-full rounded-full ${v.readyForSowing ? "bg-brand-600" : "bg-[#d3a04c]"}`} style={{ width: `${pct}%` }} />
                          </span>
                          <span className="whitespace-nowrap">{t("rain.ofTarget", { total: v.totalMm, target: v.targetMm })}</span>
                        </span>
                        {v.estimatedMm > 0 && <span className="mt-1 block text-sm text-muted">{t("rain.auto.part", { mm: v.estimatedMm })}</span>}
                        {ahead.length > 0 && (
                          <span className="mt-1 block text-sm text-muted">
                            {t("rain.auto.next", { days: ahead.length, mm: Math.round(ahead.reduce((sum, each) => sum + each.mm, 0) * 10) / 10 })}
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap text-muted" {...(v.lastRainedOn && { "data-label": t("rain.last") })}>
                        {v.lastRainedOn && <>{v.lastMm ?? 0} mm, <Day day={v.lastRainedOn} /></>}
                      </td>
                      <td className="num end"><Badge tone={v.readyForSowing ? "good" : "neutral"}>{v.readyForSowing ? t("rain.ready") : t("rain.waiting")}</Badge></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}</Paged>
        </Section>
        </>
      )}

      {tab === "entries" && (
        <>
          <Section
            title={t("rain.auto.title")}
            note={<>{t("rain.auto.help")} <a href="https://open-meteo.com/" target="_blank" rel="noreferrer" className="underline underline-offset-2">{t("rain.auto.credit")}</a></>}
            actions={<button type="button" className={ui.secondary} disabled={busy} onClick={() => void getRain()}><CloudDownload aria-hidden size={17} /> {t(busy ? "auth.wait" : "rain.auto.button")}</button>}
          >
            {fetchProblem && <Notice tone="bad" role="alert">{fetchProblem}</Notice>}
          </Section>
        <Section title={t("rain.recentTitle")}>
          {recent.length === 0 ? (
            <Empty>{t("rain.noLogs")}</Empty>
          ) : (
            <Paged rows={recent}>{(page) => (
              <ul className="divide-y divide-line border-y border-line">
                {page.map((log) => (
                  <li key={`${log.villageId}-${log.rainedOn}`} className="flex items-center gap-3 py-2">
                    <span className="flex-1">
                      <span className="block font-medium">{village(log)}</span>
                      <span className="block text-sm text-muted"><Day day={log.rainedOn} />{log.estimate && <> · {t("rain.auto.estimate")}</>}</span>
                    </span>
                    <span className="whitespace-nowrap">{log.mm} mm</span>
                    <button type="button" className={ui.ghost} onClick={() => open(log)}>
                      {t("rain.edit")}
                    </button>
                  </li>
                ))}
              </ul>
            )}</Paged>
          )}
        </Section>
        </>
      )}
    </div>
  );
}
