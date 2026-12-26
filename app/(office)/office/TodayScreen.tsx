"use client";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { When } from "@/components/When";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { rupees } from "@/shared/money";
import type { OfficeToday } from "@/shared/schemas/office";
import { Problem, useErrorText } from "./khata/parts";

const REFRESH = 30_000;

/** The first screen of the day: only what waits for someone in the office, the most pressing first. */
export function TodayScreen({ first }: { first: OfficeToday }) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const today = useQuery({ queryKey: ["office", "today"], queryFn: () => call<OfficeToday>("/api/office/today"), initialData: first, refetchInterval: REFRESH });
  const data = today.data;
  const names = (list: string[]) => list.slice(0, 4).join(", ") + (list.length > 4 ? ` +${list.length - 4}` : "");
  const since = (at: string | null) => at && <>{t("home.since")} <When at={at} /></>;
  const cards = [
    { key: "disputes", href: "/office/review", count: data.disputes.count, more: since(data.disputes.since), urgent: true },
    { key: "broken", href: "/office/machines", count: data.broken.count, more: names(data.broken.names), urgent: true },
    { key: "requests", href: "/office/requests", count: data.requests.count, more: since(data.requests.since), urgent: true },
    { key: "lateTools", href: "/office/tools", count: data.lateTools.count, more: names(data.lateTools.names) },
    { key: "waiting", href: "/office/board?tab=queue", count: data.waiting.count, more: t("home.planHint") },
    { key: "service", href: "/office/machines", count: data.service.count, more: names(data.service.names) },
    { key: "cash", href: "/office/khata", count: data.cash.count, more: <>{rupees(data.cash.amount)}, {since(data.cash.since)}</> },
    { key: "parts", href: "/office/machines", count: data.parts.count, more: names(data.parts.names) },
    { key: "messages", href: "/office/messages", count: data.messages.count, more: null },
  ];
  const open = cards.filter((card) => card.count > 0);
  const clear = cards.filter((card) => card.count === 0);
  return (
    <div className="grid gap-5">
      <header>
        <h1 className="text-2xl font-bold">{t("home.title")}</h1>
        <p className="mt-1 text-muted">{t("home.jobs", data.jobs)}</p>
      </header>
      <Problem text={today.isError ? errorText(today.error) : undefined} />
      {open.length === 0 && <p className={`${ui.card} p-6 font-medium`}>{t("home.nothing")}</p>}
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {open.map((card) => (
          <li key={card.key}>
            <Link href={card.href} className={`${ui.card} flex h-full items-center gap-4 p-4 hover:bg-brand-50 ${card.urgent ? "border-l-4 border-l-danger" : "border-l-4 border-l-gold"}`}>
              <strong className={`min-w-12 text-center text-3xl ${card.urgent ? "text-danger" : "text-gold-700"}`}>{card.count}</strong>
              <span className="flex-1">
                <span className="block font-semibold">{t(`home.card.${card.key}`, { count: card.count })}</span>
                {card.more && <span className="block text-sm text-muted">{card.more}</span>}
              </span>
              <ChevronRight aria-hidden className="size-5 shrink-0 text-muted" />
            </Link>
          </li>
        ))}
      </ul>
      {clear.length > 0 && (
        <p className="flex items-start gap-2 text-sm text-muted">
          <CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0 text-brand-600" />
          <span>{t("home.clear")} {clear.map((card) => t(`home.name.${card.key}`)).join(", ")}</span>
        </p>
      )}
    </div>
  );
}
