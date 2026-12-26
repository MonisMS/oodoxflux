"use client";
import { CloudRain } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Field } from "@/components/Field";
import { Badge, Empty, Notice, Section, Stats, Paged } from "@/components/kit";
import { When } from "@/components/When";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { WHAT_IF_DAYS, type SowingVillage, type WhatIfResult } from "@/shared/schemas/rain";
import { addDays, useName } from "../board/parts";
import { Day, Problem, useErrorText } from "../khata/parts";

/** Tries a day of rain before it comes: who gets the seed drill in the five days after it, who misses out and what would help. Nothing is saved. */
export function WhatIf({ villages, today }: { villages: SowingVillage[]; today: string }) {
  const { t } = useTranslation();
  const name = useName();
  const errorText = useErrorText();
  const [villageIds, setVillageIds] = useState(villages.map((village) => village.villageId));
  const [rainDay, setRainDay] = useState(addDays(today, 1));
  const [result, setResult] = useState<WhatIfResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function see(event: FormEvent) {
    event.preventDefault();
    setProblem("");
    setResult(null);
    if (villageIds.length === 0) return setProblem(t("rain.whatIf.chooseVillage"));
    if (!rainDay || rainDay <= today || rainDay > addDays(today, WHAT_IF_DAYS)) return setProblem(t("rain.whatIf.chooseDay", { days: WHAT_IF_DAYS }));
    setBusy(true);
    try {
      setResult(await call<WhatIfResult>("/api/rain/what-if", { body: { villageIds, rainDay } }));
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title={t("rain.whatIf.title")} note={t("rain.whatIf.help")}>
      {villages.length === 0 ? (
        <Empty icon={CloudRain}>{t("rain.whatIf.nobody")}</Empty>
      ) : (
        <div className="grid gap-6">
          <form className="grid gap-4" noValidate onSubmit={(event) => void see(event)}>
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium">{t("rain.whatIf.villages")}</legend>
              <div className="grid grid-cols-2 gap-x-4 border-y border-line py-2 sm:grid-cols-4 xl:grid-cols-6">
                {villages.map((village) => (
                  <label key={village.villageId} className="flex min-h-8 items-center gap-2.5 text-sm pointer-coarse:min-h-11 has-checked:font-medium">
                    <input name="rainVillage" type="checkbox" className="size-4 shrink-0 pointer-coarse:size-5" checked={villageIds.includes(village.villageId)}
                      onChange={(e) => { setResult(null); setVillageIds(e.target.checked ? [...villageIds, village.villageId] : villageIds.filter((id) => id !== village.villageId)); }} />
                    <span>{name(village.villageName, village.villageNameHi)} <span className="font-normal text-muted">({village.waiting})</span></span>
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="flex flex-wrap items-end gap-3">
              <Field label={t("rain.whatIf.day")}>
                <input name="rainDay" type="date" className={ui.input} min={addDays(today, 1)} max={addDays(today, WHAT_IF_DAYS)} value={rainDay} onChange={(e) => { setResult(null); setRainDay(e.target.value); }} />
              </Field>
              <button type="submit" className={ui.primary} disabled={busy}><CloudRain aria-hidden size={17} /> {t(busy ? "rain.whatIf.working" : "rain.whatIf.start")}</button>
            </div>
            <Problem text={problem} />
          </form>
          {result && <Result result={result} />}
        </div>
      )}
    </Section>
  );
}

function Result({ result }: { result: WhatIfResult }) {
  const { t } = useTranslation();
  const name = useName();
  const { rows, choices, best, short, have } = result;
  const served = rows.filter((row) => row.job);
  const missed = rows.filter((row) => !row.job);
  if (rows.length === 0) return <Empty icon={CloudRain}>{t("rain.whatIf.nobody")}</Empty>;
  const who = (row: WhatIfResult["rows"][number]) => (
    <span className="block">
      <span className="block font-medium">{row.farmerName}</span>
      <span className="block text-sm text-muted">{t("plan.place", { n: row.position })} · {name(row.villageName, row.villageNameHi)}</span>
    </span>
  );
  return (
    <div className="grid gap-6">
      <div className="grid gap-3" role="status">
        <Stats
          items={[
            { label: t("rain.whatIf.want"), value: rows.length },
            { label: t("rain.whatIf.get"), value: served.length, tone: "good" },
            { label: t("rain.whatIf.miss"), value: missed.length, tone: missed.length > 0 ? "bad" : "neutral" },
          ]}
        />
        <p className="font-medium">{t("rain.whatIf.days")} <Day day={result.firstDay} /> – <Day day={result.lastDay} /></p>
        <p className="text-sm text-muted">{t("rain.whatIf.wetDay")} {t("rain.whatIf.around")}</p>
      </div>
      {missed.length === 0 && <Notice tone="good">{t("rain.whatIf.everyone")}</Notice>}
      {choices.length > 0 && (
        <Section title={t("rain.whatIf.choices")} note={<>{short && `${t(`rain.whatIf.short.${short}`)} `}{t("rain.whatIf.have", { drills: have.drills, tractors: have.tractors, operators: have.operators, away: have.onLeave.length })}</>}>
          <ul className="divide-y divide-line border-y border-line">
            <Choice title={t("rain.whatIf.choice.nothing")} note={t("rain.whatIf.nothingHelp")} served={served.length} total={rows.length} />
            {choices.map((each) => {
              const extra = each.served - served.length;
              return (
                <Choice key={each.choice} title={t(`rain.whatIf.choice.${each.choice}`)} served={each.served} total={rows.length} extra={extra} best={each.choice === best}
                  note={each.choice === "leave" && have.onLeave.length === 0 ? t("rain.whatIf.nobodyAway") : t(`rain.whatIf.about.${each.choice}`, { names: have.onLeave.join(", ") })} />
              );
            })}
          </ul>
          {best === null && <p className="mt-3 text-sm text-muted">{t("rain.whatIf.noneHelps")}</p>}
        </Section>
      )}
      {missed.length > 0 && (
        <Section title={t("rain.whatIf.missList")} note={t("rain.whatIf.missHelp")}>
          <Paged rows={missed}>{(page) => (
            <ul className="divide-y divide-line border-y border-line">
              {page.map((row) => (
                <li key={row.bookingId} className="flex items-center justify-between gap-4 py-2.5">
                  {who(row)}
                  <a className="inline-flex shrink-0 items-center font-medium whitespace-nowrap text-brand-700 hover:underline pointer-coarse:min-h-11" href={`tel:${row.farmerPhone}`}>{row.farmerPhone}</a>
                </li>
              ))}
            </ul>
          )}</Paged>
        </Section>
      )}
      {served.length > 0 && (
        <details>
          <summary className="cursor-pointer py-2 font-medium text-brand-700">{t("rain.whatIf.getList", { count: served.length })}</summary>
          <Paged rows={served}>{(page) => (
            <ul className="divide-y divide-line border-y border-line">
              {page.map((row) => (
                <li key={row.bookingId} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-2.5">
                  {who(row)}
                  <span className="text-sm">
                    <span className="block font-medium"><When at={row.job!.startsAt} /> · {t("board.slot.hoursValue", { n: row.hours })}</span>
                    <span className="block text-muted">{row.job!.machines.join(" + ")}, {row.job!.operator}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}</Paged>
        </details>
      )}
    </div>
  );
}

function Choice({ title, note, served, total, extra, best = false }: { title: string; note: string; served: number; total: number; extra?: number; best?: boolean }) {
  const { t } = useTranslation();
  return (
    <li className={`grid gap-x-6 gap-y-2 py-3 sm:grid-cols-[minmax(0,1fr)_16rem] sm:items-center ${best ? "-mx-3 rounded-lg bg-brand-50 px-3" : ""}`}>
      <span>
        <span className="flex flex-wrap items-center gap-2 font-medium">{title} {best && <Badge tone="good">{t("rain.whatIf.best")}</Badge>}</span>
        <span className="block text-sm text-muted">{note}</span>
      </span>
      <span>
        <span className="flex items-baseline justify-between gap-3 text-sm">
          <span>{t("rain.whatIf.served", { served, total })}</span>
          {extra !== undefined && <strong className={extra > 0 ? "text-brand-700" : "font-medium text-muted"}>{extra > 0 ? t("rain.whatIf.more", { count: extra }) : t("rain.whatIf.noMore")}</strong>}
        </span>
        <span aria-hidden className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-line">
          <span className={`block h-full rounded-full ${best ? "bg-brand-600" : "bg-[#d3a04c]"}`} style={{ width: `${(served / total) * 100}%` }} />
        </span>
      </span>
    </li>
  );
}
