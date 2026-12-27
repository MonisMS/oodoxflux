"use client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowRight, ChevronDown, X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Empty, Notice, PageHeader, Section, Segments, Tabs, Paged } from "@/components/kit";
import { Sankey } from "@/components/Sankey";
import { Button } from "@/components/ui/button";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { rupees } from "@/shared/money";
import { FLOW_PERIODS, FLOWS, type Flow, type FlowTab } from "@/shared/schemas/flow";
import { FlowDetails } from "./FlowDetails";

type Choice = { id: number; name: string; nameHi: string | null };
type Key = "village" | "service" | "type";
/** Only the filters that change this chart. */
const FILTERS: Record<FlowTab, Key[]> = { requests: ["village", "service"], money: ["type"], payments: ["village", "service"], machines: ["type"] };

const [GREEN, GOLD, BLUE, CLAY, VIOLET, TEAL, RED, SAND, STONE] = ["#4d7230", "#e0a030", "#2a64a8", "#b94c26", "#7b57a8", "#008fa3", "#a93520", "#b9ab8c", "#5d675f"];
/** A colour means the same thing on every chart: green is done or earned, gold waits, red is lost. Anything else is plain. */
const COLORS: Record<string, string> = {
  booked: GREEN, billed: GREEN, open: GOLD, declined: RED, new: GOLD, called_back: GOLD, queued: GOLD, scheduled: BLUE, working: TEAL, check: VIOLET, to_bill: VIOLET, disputed: CLAY, cancelled: RED,
  diesel: GOLD, pay: VIOLET, partners: BLUE, repairs: CLAY, other: TEAL, left: GREEN, short: RED,
  paid: GREEN, owed: GOLD, cash: GREEN, upi: VIOLET, bank_transfer: BLUE, not_due: GOLD, late: RED,
  worked: GREEN, driving: BLUE, in_service: VIOLET, broken: RED, idle: SAND,
};
const colorOf = (from: string, to?: string) => (to === undefined ? (COLORS[from] ?? STONE) : from === "short" ? RED : (COLORS[to] ?? COLORS[from] ?? STONE));

/** Shown before anyone points at the chart: the part that answers the question, or needs work. */
const FIRST: Record<FlowTab, string[]> = { requests: ["open", "queued", "billed"], money: ["short", "left", "billed"], payments: ["late", "owed", "paid"], machines: ["idle", "worked"] };
/** So many machines are named in the answer. The rest are in the list. */
const NAMED = 6;

export function FlowScreen({ owner, villages, services, types }: { owner: boolean; villages: Choice[]; services: Choice[]; types: { id: number; code: string; name: string }[] }) {
  const { t, i18n } = useTranslation();
  const hindi = i18n.language === "hi";
  const params = useSearchParams();
  const tabs = FLOWS.filter((each) => owner || each !== "money");
  const tab = tabs.find((each) => each === params.get("tab")) ?? "requests";

  const [pointed, setPointed] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [listed, setListed] = useState(false);
  const clear = () => { setPointed(null); setPinned(null); };
  // Leaving a box for the gap beside it does not empty the panel at once.
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
  const point = (part: string | null) => {
    clearTimeout(leaving.current);
    if (part) setPointed(part);
    else leaving.current = setTimeout(() => setPointed(null), 150);
  };
  useEffect(() => () => clearTimeout(leaving.current), []);

  const set = (next: Record<string, string | null>) => {
    const query = new URLSearchParams(params);
    for (const [key, value] of Object.entries(next)) if (value) query.set(key, value); else query.delete(key);
    window.history.replaceState(null, "", query.size ? `?${query}` : window.location.pathname);
    clear();
  };
  const sent = new URLSearchParams();
  for (const key of ["period", "from", "to", ...FILTERS[tab]]) if (params.get(key)) sent.set(key, params.get(key)!);
  const address = `/api/flow/${tab}?${sent}`;
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ["flow", tab, sent.toString()], queryFn: async () => ({ tab, flow: await call<Flow>(address) }), placeholderData: keepPreviousData,
  });
  // While another tab loads, the old chart would have the wrong names.
  const flow = data?.tab === tab ? data.flow : undefined;

  const amount = (value: number) => {
    if (tab === "requests") return value.toLocaleString("en-IN");
    if (tab === "machines") return t("flow.hours", { hours: (value < 600 ? Math.round(value / 6) / 10 : Math.round(value / 60)).toLocaleString("en-IN") });
    return rupees(Math.round(value / 100));
  };
  const name = (id: string) => {
    const node = flow?.nodes.find((each) => each.id === id);
    // In a loss the middle is what had to be paid, and only a part of it was billed.
    if (tab === "money" && id === "billed" && valueOf("short") > 0) return t("flow.nodes.costs");
    return t(`flow.nodes.${id}`, { defaultValue: (hindi && node?.nameHi) || node?.name || id });
  };
  const typeName = (code: string, fallback: string) => t(`flow.nodes.type_${code}`, { defaultValue: fallback });
  const valueOf = (id: string) => flow?.nodes.find((node) => node.id === id)?.value ?? 0;
  /** The question this chart answers, answered. */
  const answer = () => {
    const share = (id: string) => Math.round((valueOf(id) / Math.max(1, flow!.total)) * 100);
    if (tab === "requests") {
      const [declined, cancelled] = [valueOf("declined"), valueOf("cancelled")];
      return `${t("flow.answer.lost", { count: declined + cancelled, declined, cancelled })} ${t("flow.answer.requests", { count: valueOf("open") })}`;
    }
    if (tab === "money") return valueOf("short") > 0 ? t("flow.answer.short", { amount: amount(valueOf("short")) }) : t("flow.answer.money", { amount: amount(valueOf("left")), billed: amount(valueOf("billed")) });
    if (tab === "payments") return t(valueOf("late") > 0 ? "flow.answer.payments" : "flow.answer.paymentsOnTime", { owed: amount(valueOf("owed")), late: amount(valueOf("late")) });
    const { unused } = flow!;
    const names = unused.slice(0, NAMED).join(", ") + (unused.length > NAMED ? ` ${t("flow.answer.andMore", { count: unused.length - NAMED })}` : "");
    return `${t("flow.answer.unused", { count: unused.length, names })} ${t("flow.answer.machines", { worked: share("worked"), idle: share("idle") })}`;
  };

  const known = (part: string | null | undefined) => (part && flow && (part.includes(">") ? flow.links.some(({ from, to }) => `${from}>${to}` === part) : flow.nodes.some(({ id }) => id === part)) ? part : null);
  const open = known(pinned);
  const active = open ?? known(pointed);
  const dates = Boolean(params.get("from") && params.get("to"));
  const period = FLOW_PERIODS.find((each) => each === params.get("period")) ?? "season";
  const filtered = dates || period !== "season" || FILTERS[tab].some((key) => params.get(key));
  const choices: Record<Key, { id: number; text: string }[]> = {
    village: villages.map((each) => ({ id: each.id, text: (hindi && each.nameHi) || each.name })),
    service: services.map((each) => ({ id: each.id, text: (hindi && each.nameHi) || each.name })),
    type: types.map((each) => ({ id: each.id, text: typeName(each.code, each.name) })),
  };
  const chosen = (dates ? 1 : 0) + FILTERS[tab].filter((key) => params.get(key)).length;
  // On a phone these boxes would push the chart off the screen, so a button opens them.
  const folded = more ? "" : "max-sm:hidden";

  return (
    <div className="grid grid-cols-1 gap-6">
      <PageHeader title={t("flow.title")} note={t("flow.note")} />
      <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
        <div className="min-w-0 flex-1 basis-80"><Tabs label={t("flow.title")} value={tab} items={tabs.map((value) => ({ value, label: t(`flow.tabs.${value}`) }))} onSelect={(value) => set({ tab: value === "requests" ? null : value })} /></div>
        <div className="flex items-center justify-between gap-2 max-sm:w-full"><Segments label={t("business.period")} value={dates ? null : period} items={FLOW_PERIODS.map((value) => ({ value, label: t(`business.${value}`) }))} onSelect={(value) => set({ period: value === "season" ? null : value, from: null, to: null })} />
          <Button type="button" variant="outline" aria-expanded={more} onClick={() => setMore(!more)} className="h-11 border-input px-2.5 sm:hidden">{t("flow.filters")}{chosen > 0 && ` (${chosen})`}</Button>
        </div>
      </div>
      <div className={`flex flex-wrap items-end gap-x-5 gap-y-3 sm:items-center ${folded}`}>
        {(["from", "to"] as const).map((side) => (
          <label key={side} className="grid min-w-0 gap-1 text-sm font-medium max-sm:flex-1 sm:flex sm:items-center sm:gap-2">{t(`flow.${side}`)}
            <DateBox name={side} value={(dates && params.get(side)) || flow?.[side] || ""} onChange={(day) => flow && set({ from: flow.from, to: flow.to, [side]: day, period: null })} />
          </label>
        ))}
        {FILTERS[tab].map((key) => (
          <label key={key} className="grid gap-1 text-sm font-medium whitespace-nowrap max-sm:w-full sm:flex sm:items-center sm:gap-2">{t(`flow.${key}`)}
            <select name={key} className={`${ui.input} sm:w-44`} value={params.get(key) ?? ""} onChange={(event) => set({ [key]: event.target.value || null })}>
              <option value="">{t("flow.all")}</option>
              {choices[key].map(({ id, text }) => <option key={id} value={id}>{text}</option>)}
            </select>
          </label>
        ))}
        {filtered && <button type="button" className={ui.ghost} onClick={() => set({ period: null, from: null, to: null, village: null, service: null, type: null })}><X size={16} aria-hidden /> {t("flow.clear")}</button>}
      </div>

      {error && !flow ? (
        <Notice tone="bad" role="alert">{t("design.error")} <button type="button" className={ui.secondary} onClick={() => refetch()}>{t("design.retry")}</button></Notice>
      ) : !flow ? (
        <div className="h-[28rem] animate-pulse rounded-lg bg-canvas motion-reduce:animate-none" role="status"><span className="sr-only">{t("auth.wait")}</span></div>
      ) : (
        <Section title={t(`flow.question.${tab}`)} note={(
          <span className="grid gap-0.5 text-base font-medium text-ink">
            {flow.nodes.length > 0 && <span>{answer()}</span>}
            {flow.older && <span className="text-danger">{t("flow.answer.older", { amount: amount(flow.older.value), count: flow.older.farmers })} <Link href="/office/khata?show=late" className="underline underline-offset-2 pointer-coarse:inline-block pointer-coarse:py-2">{t("flow.answer.seeLate")}</Link></span>}
          </span>
        )}>
          {flow.nodes.length === 0 ? <Empty>{t("flow.none")}</Empty> : (
            <div className="grid gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
              <div className="min-w-0" aria-busy={isFetching}>
                <Sankey nodes={flow.nodes} links={flow.links} label={t(`flow.question.${tab}`)} name={name} amount={amount} color={colorOf} active={active} onPoint={point} onOpen={setPinned} />
                <div className="mt-2 flex items-center justify-between gap-x-4 max-sm:flex-wrap">
                  <p className="text-sm text-muted">{t(`flow.help.${tab}`)}</p>
                  <button type="button" aria-expanded={listed} className={`${ui.ghost} shrink-0 max-sm:mt-2`} onClick={() => setListed(!listed)}>{t("flow.table")} <ChevronDown size={16} aria-hidden className={listed ? "rotate-180" : ""} /></button>
                </div>
                {listed && (
                  <Paged rows={flow.links}>{(page) => (
                    <ul className="divide-y divide-line border-y border-line">
                      {page.map((link) => (
                        <li key={`${link.from}>${link.to}`}>
                          <button type="button" className="flex min-h-11 w-full items-center justify-between gap-4 text-left hover:bg-canvas" onClick={() => setPinned(`${link.from}>${link.to}`)}>
                            <span className="flex min-w-0 flex-wrap items-center gap-x-2">{name(link.from)} <ArrowRight size={15} aria-hidden className="text-muted" /> {name(link.to)}</span>
                            <b className="font-semibold">{amount(link.value)}</b>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}</Paged>
                )}
              </div>
              <FlowDetails tab={tab} flow={flow} part={active ?? FIRST[tab].find((part) => known(part)) ?? null} pinned={open !== null} address={address} name={name} amount={amount} color={colorOf} onClose={clear} onOpen={setPinned} />
            </div>
          )}
        </Section>
      )}
    </div>
  );
}

/** Typing a date passes through half-typed years, so the chart waits until the typing stops. */
function DateBox({ name, value, onChange }: { name: string; value: string; onChange: (day: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <input
      type="date" name={name} min="2020-01-01" max="2099-12-31" className={`${ui.input} sm:w-38`} value={draft ?? value}
      onChange={(event) => {
        const day = event.target.value;
        setDraft(day);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => { setDraft(null); if (day >= "2020-01-01" && day <= "2099-12-31") onChange(day); }, 700);
      }}
    />
  );
}
