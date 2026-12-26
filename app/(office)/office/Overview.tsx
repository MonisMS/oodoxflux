"use client";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ArrowUpRight, CalendarDays, ListOrdered, Sprout, Plus } from "lucide-react";
import Link from "next/link";
import { call } from "@/lib/api-client";
import { dateText } from "@/shared/dates";
import type { OfficeToday } from "@/shared/schemas/office";
import type { VillageRainSummary } from "@/shared/schemas/rain";
import { ui } from "@/lib/ui";
import { TodayList } from "./TodayList";
import { VillageMap } from "./VillageMap";

const REFRESH = 30_000;

export function Overview({
  villages,
  today,
  todo,
}: {
  villages: VillageRainSummary[];
  today: string;
  todo: OfficeToday;
}) {
  const { t, i18n } = useTranslation();
  const live = useQuery({
    queryKey: ["office", "today"],
    queryFn: () => call<OfficeToday>("/api/office/today"),
    initialData: todo,
    refetchInterval: REFRESH,
  });
  const data = live.data;
  const totalJobs = data.jobs.booked + data.jobs.working + data.jobs.done;
  const metrics = [
    { icon: CalendarDays, label: "jobs", value: totalJobs, path: "board" },
    { icon: ListOrdered, label: "waiting", value: data.waiting.count, path: "board?view=queue" },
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
      <TodayList first={data} />
      <VillageMap villages={villages} />
    </div>
  );
}
