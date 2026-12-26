"use client";
import dynamic from "next/dynamic";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import * as Progress from "@radix-ui/react-progress";
import { CloudRain, MapPin } from "lucide-react";
import type { VillageRainSummary } from "@/shared/schemas/rain";
import { ui } from "@/lib/ui";

const MapLayer = dynamic(() => import("./MapLayer"), {
  ssr: false,
  loading: () => <div className="h-full animate-pulse bg-brand-50" />,
});

export function VillageMap({ villages }: { villages: VillageRainSummary[] }) {
  const { t, i18n } = useTranslation();
  const [id, select] = useState<number>();
  const selected = villages.find((v) => v.villageId === id) ?? villages[0];
  if (!selected) return null;
  const label = (v: VillageRainSummary) => (i18n.language === "hi" && v.villageNameHi) || v.villageName;
  const progress = Math.min(100, (100 * selected.totalMm) / selected.targetMm);
  return (
    <section className={ui.card + " overflow-hidden"}>
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-bold">
            <MapPin size={22} />
            {t("design.map")}
          </h2>
          <p className="text-sm text-muted">{t("design.region")}</p>
        </div>
        <select
          className={ui.input + " max-w-64"}
          aria-label={t("design.choose")}
          value={selected.villageId}
          onChange={(e) => select(Number(e.target.value))}
        >
          {villages.map((v) => (
            <option key={v.villageId} value={v.villageId}>
              {label(v)}
            </option>
          ))}
        </select>
      </div>
      <div className="grid border-t border-line xl:grid-cols-[1fr_300px]">
        <div className="relative isolate h-64 sm:h-96">
          <MapLayer villages={villages} selected={selected} select={select} />
        </div>
        <div className="space-y-4 p-5" aria-live="polite">
          <div>
            <h3 className="text-2xl font-bold">{label(selected)}</h3>
            <p className="text-muted">{selected.districtName}</p>
          </div>
          <p className="flex items-center gap-2 text-muted">
            <CloudRain size={20} />
            {t("design.rain")}
          </p>
          <strong className="block text-2xl">
            {selected.totalMm} / {selected.targetMm} mm
          </strong>
          <Progress.Root
            className="h-2.5 overflow-hidden rounded-full bg-line"
            value={progress}
            aria-label={t("design.rain")}
          >
            <Progress.Indicator className="h-full rounded-full bg-brand-600" style={{ width: progress + "%" }} />
          </Progress.Root>
          <p className="text-sm font-semibold">{t(selected.readyForSowing ? "rain.ready" : "rain.waiting")}</p>
          <div className="max-h-36 overflow-auto">
            {villages.map((v) => (
              <button
                key={v.villageId}
                aria-pressed={v === selected}
                className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-3 text-sm hover:bg-canvas aria-pressed:bg-brand-50 aria-pressed:font-bold"
                onClick={() => select(v.villageId)}
              >
                {label(v)}
                <span className="whitespace-nowrap">{v.totalMm} mm</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
