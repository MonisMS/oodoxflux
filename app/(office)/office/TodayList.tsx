"use client";
import { useQuery } from "@tanstack/react-query";
import { AlarmClock, Banknote, CheckCircle2, ChevronDown, ChevronRight, HandCoins, MessageSquareWarning, MessageSquareX, MessagesSquare, Package, PhoneIncoming, ReceiptText, Timer, Tractor, Users, Wrench } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Empty, Section } from "@/components/kit";
import { When } from "@/components/When";
import { Button } from "@/components/ui/button";
import { call } from "@/lib/api-client";
import { rupees } from "@/shared/money";
import type { OfficeToday } from "@/shared/schemas/office";
import { Problem, useErrorText } from "./khata/parts";

const REFRESH = 30_000;
/** The most pressing ones. The rest open with a button, so the page stays short. */
const FIRST = 7;
const LOOK = { clay: "bg-clay-50 text-clay", brand: "bg-brand-100 text-brand-700", info: "bg-info-50 text-info", gold: "bg-gold-50 text-gold-700" };

/** On the office home: only what waits for someone in the office, the most pressing first. */
export function TodayList({ first }: { first: OfficeToday }) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const today = useQuery({ queryKey: ["office", "today"], queryFn: () => call<OfficeToday>("/api/office/today"), initialData: first, refetchInterval: REFRESH });
  const data = today.data;
  const [all, setAll] = useState(false);
  const names = (list: string[]) => list.slice(0, 4).join(", ") + (list.length > 4 ? ` +${list.length - 4}` : "");
  const since = (at: string | null) => at && <>{t("home.since")} <When at={at} /></>;
  const cards = [
    { key: "lateJobs", icon: Timer, look: LOOK.clay, href: "/office?show=late#home-table", count: data.jobs.late, more: t("home.lateHint") },
    { key: "disputes", icon: MessageSquareWarning, look: LOOK.clay, href: "/office/review", count: data.disputes.count, more: since(data.disputes.since) },
    { key: "broken", icon: Tractor, look: LOOK.clay, href: "/office/machines#broken", count: data.broken.count, more: names(data.broken.names) },
    { key: "requests", icon: PhoneIncoming, look: LOOK.brand, href: "/office/requests", count: data.requests.count, more: since(data.requests.since) },
    { key: "lateTools", icon: AlarmClock, look: LOOK.clay, href: "/office/tools", count: data.lateTools.count, more: names(data.lateTools.names) },
    { key: "latePayers", icon: HandCoins, look: LOOK.gold, href: "/office/khata?show=late", count: data.money.late, more: data.money.missed > 0 && t("home.missed", { count: data.money.missed }) },
    { key: "toBill", icon: ReceiptText, look: LOOK.gold, href: "/office/khata?show=bill", count: data.toBill.count, more: null },
    { key: "waiting", icon: Users, look: LOOK.info, href: "/office/board?view=queue", count: data.waiting.count, more: t("home.planHint") },
    { key: "service", icon: Wrench, look: "bg-danger-50 text-danger", href: "/office/machines#service", count: data.service.count, more: names(data.service.names) },
    { key: "cash", icon: Banknote, look: LOOK.gold, href: "/office/khata", count: data.cash.count, more: <>{rupees(data.cash.amount)}, {since(data.cash.since)}</> },
    { key: "parts", icon: Package, look: LOOK.gold, href: "/office/machines#parts", count: data.parts.count, more: names(data.parts.names) },
    { key: "failed", icon: MessageSquareX, look: LOOK.clay, href: "/office/messages?show=failed", count: data.failedMessages.count, more: null },
    { key: "messages", icon: MessagesSquare, look: LOOK.info, href: "/office/messages", count: data.messages.count, more: null },
  ];
  const open = cards.filter((card) => card.count > 0);
  const clear = cards.filter((card) => card.count === 0);
  return (
    <Section title={t("home.title")}>
      <Problem text={today.isError ? errorText(today.error) : undefined} />
      {open.length === 0 && <Empty icon={CheckCircle2}>{t("home.nothing")}</Empty>}
      <ul className="divide-y divide-line">
        {(all ? open : open.slice(0, FIRST)).map((card) => (
          <li key={card.key}>
            <Link href={card.href} className="group flex min-h-14 items-center gap-3 py-2.5">
              <span className={`grid size-9 shrink-0 place-items-center rounded-lg ${card.look}`}><card.icon size={18} aria-hidden /></span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium group-hover:underline"><strong className="font-bold">{card.count}</strong> {t(`home.card.${card.key}`, { count: card.count })}</span>
                {card.more && <span className="block text-sm text-muted">{card.more}</span>}
              </span>
              <ChevronRight aria-hidden size={17} className="shrink-0 text-muted" />
            </Link>
          </li>
        ))}
      </ul>
      {!all && open.length > FIRST && <Button type="button" variant="outline" className="mt-2 h-10 w-full border-input pointer-coarse:h-11" onClick={() => setAll(true)}>{t("home.showMore", { count: open.length - FIRST })} <ChevronDown aria-hidden /></Button>}
      {open.length > 0 && clear.length > 0 && (
        <p className="mt-3 text-sm text-muted">{t("home.clear")} {clear.map((card) => t(`home.name.${card.key}`)).join(", ")}</p>
      )}
    </Section>
  );
}
