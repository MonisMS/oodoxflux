"use client";
import { useQuery } from "@tanstack/react-query";
import { MousePointerClick, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Notice, Sheet, Paged } from "@/components/kit";
import { call } from "@/lib/api-client";
import { dateText, fromIndia } from "@/shared/dates";
import type { Flow, FlowItem, FlowList, FlowTab } from "@/shared/schemas/flow";

type Words = { name: (id: string) => string; amount: (value: number) => string; color: (from: string, to?: string) => string };

const wideScreen = "(min-width: 64rem)";
const watch = (changed: () => void) => {
  const media = window.matchMedia(wideScreen);
  media.addEventListener("change", changed);
  return () => media.removeEventListener("change", changed);
};
const useWide = () => useSyncExternalStore(watch, () => window.matchMedia(wideScreen).matches, () => true);

/** What is behind the part the reader points at. Pressed, it stays for a minute with the whole list. On a phone it comes up from below. */
export function FlowDetails({ tab, flow, part, pinned, address, onClose, onOpen, ...words }: Words & {
  tab: FlowTab; flow: Flow; part: string | null; pinned: { part: string; until: number } | null; address: string; onClose: () => void; onOpen: (part: string) => void;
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
      <p className="text-3xl font-semibold tracking-tight">{amount(found.value)}</p>
      <p className="mt-1 text-sm text-muted">
        {found.value > 0 && share === 0 ? t("flow.shareSmall") : t(`flow.share.${tab}`, { share })}
        {tab !== "requests" && from !== "left" && to !== "left" && from !== "short" && <> · {t(`flow.things.${tab}`, { count: found.count })}</>}
      </p>
      {pinned && <Countdown key={pinned.until} until={pinned.until} />}
      {to === undefined && <Ways flow={flow} id={part} onOpen={onOpen} {...words} />}
      {pinned ? <WholeList key={part} address={`${address}&part=${encodeURIComponent(part)}`} tab={tab} amount={amount} /> : (
        <>
          <Items title={t(tab === "requests" ? "flow.newest" : "flow.largest")} items={found.top} tab={tab} amount={amount} />
          {found.top.some((item) => item.day || item.title) && <p className="mt-3 flex items-center gap-2 text-sm text-muted"><MousePointerClick size={16} aria-hidden /> {t("flow.press")}</p>}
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

/** How long the panel stays: a thin line that runs out in a minute. */
function Countdown({ until }: { until: number }) {
  const { t } = useTranslation();
  const [left, setLeft] = useState(60);
  useEffect(() => {
    const timer = setInterval(() => setLeft(Math.max(0, Math.ceil((until - Date.now()) / 1000))), 500);
    return () => clearInterval(timer);
  }, [until]);
  return (
    <div className="mt-3">
      <div className="h-1 overflow-hidden rounded-full bg-line"><span className="block h-full rounded-full bg-brand-600" style={{ width: `${(left / 60) * 100}%` }} /></div>
      <p className="mt-1 text-sm text-muted">{t("flow.closes", { seconds: left })}</p>
    </div>
  );
}

/** Where a box gets its amount from, and where it goes. */
function Ways({ flow, id, onOpen, name, amount, color }: Words & { flow: Flow; id: string; onOpen: (part: string) => void }) {
  const { t } = useTranslation();
  const sides = [
    { title: t("flow.comes"), rows: flow.links.filter((link) => link.to === id).map((link) => ({ ...link, other: link.from })) },
    { title: t("flow.goes"), rows: flow.links.filter((link) => link.from === id).map((link) => ({ ...link, other: link.to })) },
  ].filter((side) => side.rows.length > 0);
  return sides.map((side) => {
    const rows = [...side.rows].sort((a, b) => b.value - a.value);
    return (
      <section key={side.title} className="mt-4">
        <h4 className="text-sm font-semibold text-muted">{side.title}</h4>
        <Paged rows={rows} size={6}>{(page) => (
          <ul className="mt-1">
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
      </section>
    );
  });
}

function WholeList({ address, tab, amount }: { address: string; tab: FlowTab; amount: Words["amount"] }) {
  const { t } = useTranslation();
  const list = useQuery({ queryKey: ["flow-list", address], queryFn: () => call<FlowList>(address) });
  if (list.error) return <div className="mt-4"><Notice tone="bad" role="alert">{t("design.error")}</Notice></div>;
  if (!list.data) return <p role="status" className="mt-4 text-muted">{t("auth.wait")}</p>;
  return (
    <>
      <Paged key={address} rows={list.data.items}>{(page) => <Items title={t("flow.list", { count: list.data.count })} items={page} tab={tab} amount={amount} />}</Paged>
      {list.data.count > list.data.items.length && <p className="mt-3 text-sm text-muted">{t("flow.first", { count: list.data.items.length })}</p>}
    </>
  );
}

function Items({ title, items, tab, amount }: { title: ReactNode; items: FlowItem[]; tab: FlowTab; amount: Words["amount"] }) {
  const { t, i18n } = useTranslation();
  const hindi = i18n.language === "hi";
  if (items.length === 0) return null;
  // What is left over is a sum, not a thing with a page of its own.
  if (items.length === 1 && !items[0]!.day && !items[0]!.title) return null;
  return (
    <section className="mt-4">
      <h4 className="text-sm font-semibold text-muted">{title}</h4>
      <ul className="mt-1 divide-y divide-line">
        {items.map((item, index) => {
          const service = (hindi && item.serviceHi) || item.service;
          const facts = [(hindi && item.villageHi) || item.village, service, item.note, item.day && dateText(fromIndia(item.day, 12), i18n.language)].filter(Boolean);
          const row = (
            <>
              <span className="min-w-0"><b className="block font-semibold">{item.title || t(item.day ? "flow.shared" : "flow.nodes.short")}</b><span className="block text-sm text-muted">{facts.join(" · ")}</span></span>
              {tab !== "requests" && <span className="shrink-0 font-medium whitespace-nowrap">{amount(item.value)}</span>}
            </>
          );
          return (
            <li key={index}>
              {item.href ? <Link href={item.href} className="flex min-h-12 items-center justify-between gap-3 py-1.5 hover:bg-canvas">{row}</Link> : <div className="flex min-h-12 items-center justify-between gap-3 py-1.5">{row}</div>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
