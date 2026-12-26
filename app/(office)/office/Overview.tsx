"use client";
import { useTranslation } from "react-i18next";
import { ArrowUpRight, CalendarDays, ListOrdered, Sprout, Plus } from "lucide-react";
import Link from "next/link";
import { dateText } from "@/shared/dates";
import type { OfficeToday } from "@/shared/schemas/office";
import type { VillageRainSummary } from "@/shared/schemas/rain";
import { ui } from "@/lib/ui";
import { TodayList } from "./TodayList";
import { VillageMap } from "./VillageMap";

export function Overview({
  villages,
  today,
  counts,
  todo,
}: {
  villages: VillageRainSummary[];
  today: string;
  counts: { jobs: number; waiting: number };
  todo: OfficeToday;
}) {
  const { t, i18n } = useTranslation();
  const metrics = [
    { icon: CalendarDays, label: "jobs", value: counts.jobs, path: "board" },
    { icon: ListOrdered, label: "waiting", value: counts.waiting, path: "board?view=queue" },
    {
      icon: Sprout,
      label: "ready",
      value: villages.filter((v) => v.readyForSowing).length + " / " + villages.length,
      path: "rain",
    },
  ];
  return (
    <div className="grid gap-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1>{t("menu.office")}</h1>
          <p className="text-muted">{dateText(new Date(today + "T12:00:00+05:30"), i18n.language)}</p>
        </div>
        <Link className={ui.primary} href="/office/requests">
          <Plus size={18} />
          {t("menu.requests")}
        </Link>
      </header>
      <div className="metrics grid grid-cols-3 gap-2 sm:gap-4">
        {metrics.map(({ icon: Icon, label, value, path }) => (
          <Link key={path} href={"/office/" + path} className={ui.card + " grid gap-2 p-3 sm:p-5"}>
            <span className="flex items-center justify-between">
              <Icon size={22} />
              <ArrowUpRight size={17} />
            </span>
            <strong className="text-xl sm:text-3xl">{value}</strong>
            <span className="text-sm font-medium">{t("design." + label)}</span>
          </Link>
        ))}
      </div>
      <TodayList first={todo} />
      <VillageMap villages={villages} />
    </div>
  );
}
