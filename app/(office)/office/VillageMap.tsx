"use client";
import dynamic from "next/dynamic";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import * as Progress from "@radix-ui/react-progress";
import { Badge, Section } from "@/components/kit";
import type { VillageForecast, VillageRainSummary } from "@/shared/schemas/rain";
import { ui } from "@/lib/ui";
import { dateText, fromIndia } from "@/shared/dates";
import { Day } from "./khata/parts";

const MapLayer = dynamic(() => import("./MapLayer"), {
  ssr: false,
  loading: () => <div className="h-full animate-pulse bg-canvas" />,
});

/** The key and the list use the marker colours of MapLayer. */
const Dot = ({ ready }: { ready: boolean }) => <span aria-hidden className={`size-2.5 shrink-0 rounded-full ${ready ? "bg-brand-600" : "bg-[#d3a04c]"}`} />;

export function VillageMap({ villages, forecast }: { villages: VillageRainSummary[]; forecast: VillageForecast[] | undefined }) {
  const { t, i18n } = useTranslation();
  const [id, select] = useState<number>();
  const selected = villages.find((v) => v.villageId === id) ?? villages[0];
  if (!selected) return null;
  const ahead = forecast?.find((each) => each.villageId === selected.villageId)?.days ?? [];
  const label = (v: VillageRainSummary) => (i18n.language === "hi" && v.villageNameHi) || v.villageName;
  const progress = Math.min(100, (100 * selected.totalMm) / selected.targetMm);
  const ready = villages.filter((v) => v.readyForSowing).length;
  return (
    <Section
      title={t("design.map")}
      note={t("design.region")}
      actions={
        <select name="villageId" className={`${ui.input} w-52! max-sm:w-full!`} aria-label={t("design.choose")} value={selected.villageId} onChange={(e) => select(Number(e.target.value))}>
          {villages.map((v) => (
            <option key={v.villageId} value={v.villageId}>
              {label(v)}
            </option>
          ))}
        </select>
      }
    >
      <div className={`${ui.card} grid overflow-hidden lg:h-[27rem] lg:grid-cols-[minmax(0,1fr)_18rem]`}>
        <div className="relative isolate h-64 sm:h-96 lg:h-full">
          <MapLayer villages={villages} selected={selected} select={select} />
          <ul className="absolute right-3 bottom-7 z-[1000] grid gap-1 rounded-md bg-surface/90 px-2.5 py-2 text-[0.8125rem] leading-5">
            <li className="flex items-center gap-2"><Dot ready /> {t("rain.ready")} <span className="ml-auto pl-2 text-muted">{ready}</span></li>
            <li className="flex items-center gap-2"><Dot ready={false} /> {t("rain.waiting")} <span className="ml-auto pl-2 text-muted">{villages.length - ready}</span></li>
          </ul>
        </div>
        <div className="flex min-h-0 flex-col border-line max-lg:border-t lg:border-l">
          <div className="p-5" aria-live="polite">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base">{label(selected)}</h3>
                <p className="text-sm text-muted">{selected.districtName}</p>
              </div>
              <Badge tone={selected.readyForSowing ? "good" : "warn"}>{t(selected.readyForSowing ? "rain.ready" : "rain.waiting")}</Badge>
            </div>
            <p className="mt-4 text-sm text-muted">{t("design.rain")}</p>
            <p className="text-2xl font-semibold tracking-tight">
              {selected.totalMm} <span className="text-base font-normal text-muted">/ {selected.targetMm} mm</span>
            </p>
            <Progress.Root className="mt-2 h-1.5 overflow-hidden rounded-full bg-line" value={progress} aria-label={t("design.rain")}>
              <Progress.Indicator className={`h-full rounded-full ${selected.readyForSowing ? "bg-brand-600" : "bg-[#d3a04c]"}`} style={{ width: progress + "%" }} />
            </Progress.Root>
            {selected.lastRainedOn && <p className="mt-2 text-sm text-muted">{t("rain.last")}: {selected.lastMm ?? 0} mm, <Day day={selected.lastRainedOn} /></p>}
            {ahead.length > 0 && (
              <dl className="mt-3 grid grid-cols-3 gap-x-2 gap-y-1 border-t border-line pt-3 text-sm">
                <div className="col-span-3 font-medium">{t("rain.auto.ahead")}</div>
                {ahead.map(({ day, mm }) => <div key={day}><dt className="text-muted">{dateText(fromIndia(day, 12), i18n.language)}</dt><dd className="font-medium">{mm} mm</dd></div>)}
              </dl>
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto border-t border-line p-2 max-lg:hidden">
            {villages.map((v) => (
              <button
                key={v.villageId}
                type="button"
                aria-pressed={v === selected}
                className="flex min-h-9 w-full items-center gap-2.5 rounded-md px-3 text-left text-sm hover:bg-canvas aria-pressed:bg-canvas aria-pressed:font-semibold pointer-coarse:min-h-11"
                onClick={() => select(v.villageId)}
              >
                <Dot ready={v.readyForSowing} />
                <span className="flex-1">{label(v)}</span>
                <span className="font-normal whitespace-nowrap text-muted">{v.totalMm} mm</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </Section>
  );
}
