"use client";
import { useQuery } from "@tanstack/react-query";
import { MousePointerClick, Phone, X } from "lucide-react";
import Link from "next/link";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Notice, Segments, Sheet, Paged } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { call } from "@/lib/api-client";
import { dateText, fromIndia } from "@/shared/dates";
import { isWaiting, type Flow, type FlowItem, type FlowList, type FlowTab } from "@/shared/schemas/flow";

type Words = { name: (id: string) => string; amount: (value: number) => string; color: (from: string, to?: string) => string };

const wideScreen = "(min-width: 64rem)";
const watch = (changed: () => void) => {
  const media = window.matchMedia(wideScreen);
  media.addEventListener("change", changed);
  return () => media.removeEventListener("change", changed);
};
const useWide = () => useSyncExternalStore(watch, () => window.matchMedia(wideScreen).matches, () => true);

/** What is behind the part the reader points at. Pressed, it stays with the whole list until it is closed. On a phone it comes up from below. */
export function FlowDetails({ tab, flow, part, pinned, address, onClose, onOpen, ...words }: Words & {
  tab: FlowTab; flow: Flow; part: string | null; pinned: boolean; address: string; onClose: () => void; onOpen: (part: string) => void;
}) {
  const { t } = useTranslation();
  const wide = useWide();
  const { name, amount } = words;
  const [from, to] = part?.split(">") ?? [];
  const found = part === null ? undefined : to === undefined ? flow.nodes.find(({ id }) => id === part) : flow.links.find((link) => link.from === from && link.to === to);
  const title = to === undefined ? name(from ?? "") : `${name(from!)} → ${name(to)}`;
  const share = Math.round(((found?.value ?? 0) / Math.max(1, flow.total)) * 100);
  const body = found && part && (
    <>
      <p className="flex flex-wrap items-baseline gap-x-3 text-sm text-muted">
        <b className="text-3xl font-semibold tracking-tight text-ink">{amount(found.value)}</b>
        <span>
        {found.value > 0 && share === 0 ? t("flow.shareSmall") : t(`flow.share.${tab}`, { share })}
        {tab !== "requests" && from !== "left" && to !== "left" && from !== "short" && <> · {t(`flow.things.${tab}`, { count: found.count })}</>}
        </span>
      </p>
      {pinned ? <Opened key={part} flow={flow} tab={tab} part={part} address={address} onOpen={onOpen} {...words} /> : (
        <>
          <Items title={t(isWaiting(tab, part) ? "flow.longest" : tab === "requests" ? "flow.newest" : "flow.largest")} items={found.top} tab={tab} amount={amount} />
          {found.top.some(isThing) && <p className="mt-3 flex items-center gap-2 text-sm text-muted"><MousePointerClick size={16} aria-hidden /> {t("flow.press")}</p>}
        </>
      )}
    </>
  );
  if (!wide) return <Sheet open={Boolean(pinned && found)} onClose={onClose} title={title}>{body}</Sheet>;
  return (
    <aside aria-label={t("flow.details")} className="sankey-panel">
      {body ? (
        <>
          <div className="mb-2 flex items-start justify-between gap-3">
            <h3 className="text-lg">{title}</h3>
            {pinned && <button type="button" onClick={onClose} aria-label={t("design.close")} className="-mt-1 -mr-2 grid size-10 shrink-0 place-items-center rounded-lg text-muted hover:bg-canvas hover:text-ink"><X size={18} /></button>}
          </div>
          {body}
        </>
      ) : (
        <div className="grid justify-items-start gap-2 text-muted">
          <MousePointerClick size={24} strokeWidth={1.6} aria-hidden />
          <p>{t("flow.empty")}</p>
        </div>
      )}
    </aside>
  );
}

/** A part that was pressed: who is behind it, and for a box also where it comes from and goes to. One at a time, so nobody scrolls past one to reach another. */
function Opened({ flow, tab, part, address, onOpen, ...words }: Words & { flow: Flow; tab: FlowTab; part: string; address: string; onOpen: (part: string) => void }) {
  const { t } = useTranslation();
  const box = flow.nodes.find(({ id }) => id === part);
  const views = [
    // What is left over is a sum, so there is nothing to list.
    ...(!box || box.top.some(isThing) ? ["list" as const] : []),
    ...(box && flow.links.some(({ to }) => to === part) ? ["comes" as const] : []),
    ...(box && flow.links.some(({ from }) => from === part) ? ["goes" as const] : []),
  ];
  const [chosen, setChosen] = useState<(typeof views)[number]>();
  const view = views.find((each) => each === chosen) ?? views[0];
  return (
    <div className="mt-3">
      {views.length > 1 && <Segments label={t("flow.details")} value={view ?? null} onSelect={setChosen} items={views.map((value) => ({ value, label: t(value === "list" ? "flow.listTab" : `flow.${value}`) }))} />}
      {view === "list" ? <WholeList address={`${address}&part=${encodeURIComponent(part)}`} tab={tab} part={part} amount={words.amount} />
        : view && <Ways flow={flow} id={part} side={view} onOpen={onOpen} {...words} />}
    </div>
  );
}

/** Where a box gets its amount from, or where it goes. */
function Ways({ flow, id, side, onOpen, name, amount, color }: Words & { flow: Flow; id: string; side: "comes" | "goes"; onOpen: (part: string) => void }) {
  const rows = flow.links.filter((link) => (side === "comes" ? link.to : link.from) === id)
    .map((link) => ({ ...link, other: side === "comes" ? link.from : link.to })).sort((a, b) => b.value - a.value);
  return (
    <Paged rows={rows} size={8}>{(page) => (
      <ul className="mt-3">
        {page.map((row) => (
          <li key={row.other}>
            <button type="button" onClick={() => onOpen(`${row.from}>${row.to}`)} className="grid min-h-9 pointer-coarse:min-h-11 w-full content-center gap-1 rounded text-left text-sm hover:bg-canvas">
              <span className="flex justify-between gap-3"><span>{name(row.other)}</span><b className="font-semibold">{amount(row.value)}</b></span>
              <span aria-hidden className="block h-1 rounded-full" style={{ width: `${Math.max(2, (row.value / rows[0]!.value) * 100)}%`, background: color(row.from, row.to) }} />
            </button>
          </li>
        ))}
      </ul>
    )}</Paged>
  );
}

/** A request, a bill, a cost or a machine. What is left over is a sum, not a thing with a page of its own. */
const isThing = (item: FlowItem) => Boolean(item.day || item.title);

function WholeList({ address, tab, part, amount }: { address: string; tab: FlowTab; part: string; amount: Words["amount"] }) {
  const { t } = useTranslation();
  const list = useQuery({ queryKey: ["flow-list", address], queryFn: () => call<FlowList>(address) });
  if (list.error) return <div className="mt-4"><Notice tone="bad" role="alert">{t("design.error")}</Notice></div>;
  if (!list.data) return <p role="status" className="mt-4 text-muted">{t("auth.wait")}</p>;
  return (
    <>
      <Paged key={address} rows={list.data.items} size={5}>{(page) => <Items title={<>{t("flow.list", { count: list.data.count })}{isWaiting(tab, part) && `, ${t("flow.longestFirst")}`}</>} items={page} tab={tab} amount={amount} />}</Paged>
      {list.data.count > list.data.items.length && <p className="mt-3 text-sm text-muted">{t("flow.first", { count: list.data.items.length })}</p>}
    </>
  );
}

function Items({ title, items, tab, amount }: { title: ReactNode; items: FlowItem[]; tab: FlowTab; amount: Words["amount"] }) {
  const { t, i18n } = useTranslation();
  const hindi = i18n.language === "hi";
  if (items.length === 0) return null;
  if (!items.some(isThing)) return null;
  return (
    <section className="mt-4">
      <h4 className="text-sm font-semibold text-muted">{title}</h4>
      <ul className="mt-1 divide-y divide-line">
        {items.map((item, index) => {
          const service = (hindi && item.serviceHi) || item.service;
          const facts = [(hindi && item.villageHi) || item.village, tab !== "payments" && service, item.note, item.day && dateText(fromIndia(item.day, 12), i18n.language)].filter(Boolean);
          const row = (
            <>
              <span className="min-w-0"><b className="block font-semibold">{item.title || t(item.day ? "flow.shared" : "flow.nodes.short")}</b><span className="block text-sm text-muted">{facts.join(" · ")}</span></span>
              {tab !== "requests" && <span className="shrink-0 font-medium whitespace-nowrap">{amount(item.value)}</span>}
            </>
          );
          return (
            <li key={index} className="flex items-center gap-2">
              {item.href ? <Link href={item.href} className="flex min-h-12 min-w-0 flex-1 items-center justify-between gap-3 py-1.5 hover:bg-canvas">{row}</Link> : <div className="flex min-h-12 min-w-0 flex-1 items-center justify-between gap-3 py-1.5">{row}</div>}
              {item.phone && <Button asChild variant="outline" size="icon" className="border-input pointer-coarse:size-11"><a href={`tel:+91${item.phone}`} aria-label={`${t("requests.callNow")}: ${item.title}`}><Phone aria-hidden /></a></Button>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
