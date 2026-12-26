"use client";
import { CalendarPlus, Clock, CloudRain, Timer, Tractor } from "lucide-react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { PageHeader, Stats } from "@/components/kit";
import { ui } from "@/lib/ui";
import type { OfficeToday } from "@/shared/schemas/office";
import { waitText } from "./new-booking/NewBooking";
import { TodayJobs } from "./TodayJobs";
import { TodayList } from "./TodayList";

export function Overview({ name, ready, villages, today, waiting, todo }: { name: string; ready: number; villages: number; today: string; waiting: number; todo: OfficeToday }) {
  const { t, i18n } = useTranslation();
  return (
    <div className="grid gap-8">
      <PageHeader
        tall
        title={t("home.hello", { name: name.split(" ")[0] })}
        note={new Intl.DateTimeFormat(i18n.language === "hi" ? "hi-IN" : "en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date(today + "T12:00:00+05:30"))}
        actions={
          <Link className={ui.primary} href="/office/new-booking">
            <CalendarPlus size={17} aria-hidden /> {t("menu.newBooking")}
          </Link>
        }
      />
      <Stats
        items={[
          { icon: Tractor, label: t("design.jobs"), value: todo.jobs.booked + todo.jobs.working + todo.jobs.done, note: t("home.jobsNote", todo.jobs), href: "/office/board" },
          { icon: Clock, label: t("design.waiting"), value: waiting, note: t("home.planHint"), href: "/office/board?view=queue" },
          { icon: Timer, label: t("home.speed"), value: todo.speed.seconds === null ? "–" : waitText(t, todo.speed.seconds), note: todo.speed.seconds === null ? t("home.speedNone") : t("home.speedNote", { count: todo.speed.count }) },
          { icon: CloudRain, label: t("design.ready"), value: <>{ready}<span className="text-base font-medium opacity-90"> / {villages}</span></>, note: t("home.readyNote"), href: "/office/rain" },
        ]}
      />
      <div className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <TodayJobs today={today} />
        <div className="max-xl:order-first"><TodayList first={todo} /></div>
      </div>
    </div>
  );
}
