"use client";
import { CalendarPlus, Clock, CloudRain, Tractor, Wallet } from "lucide-react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { PageHeader, Stats } from "@/components/kit";
import { ui } from "@/lib/ui";
import { useUrlTab } from "@/lib/useUrlTab";
import { rupees } from "@/shared/money";
import type { OfficeToday } from "@/shared/schemas/office";
import type { VillageRainSummary } from "@/shared/schemas/rain";
import { HOME_VIEWS, HomeTable, type HomeView } from "./HomeTable";
import { RightNow } from "./RightNow";
import { TodayList } from "./TodayList";

export function Overview({ name, villages, today, waiting, todo }: { name: string; villages: VillageRainSummary[]; today: string; waiting: number; todo: OfficeToday }) {
  const { t, i18n } = useTranslation();
  const [view, setView] = useUrlTab<HomeView>("show", HOME_VIEWS, "jobs");
  const ready = villages.filter((village) => village.readyForSowing).length;
  /** A card filters the table. On a phone the table is further down, so go there. */
  const show = (next: HomeView) => {
    setView(next);
    const table = document.getElementById("home-table");
    if (table && table.getBoundingClientRect().top > window.innerHeight - 160) table.scrollIntoView({ block: "start", behavior: "smooth" });
  };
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
          { icon: Tractor, label: t("design.jobs"), value: todo.jobs.booked + todo.jobs.working + todo.jobs.done, note: t("home.jobsNote", todo.jobs), onSelect: () => show("jobs"), active: view !== "waiting" && view !== "villages" },
          { icon: Clock, label: t("design.waiting"), value: waiting, note: t("home.waitingNote", { machines: todo.waiting.count, tools: Math.max(waiting - todo.waiting.count, 0) }), onSelect: () => show("waiting"), active: view === "waiting" },
          { icon: CloudRain, label: t("design.ready"), value: <>{ready}<span className="text-base font-medium opacity-90"> / {villages.length}</span></>, note: t("home.readyNote"), onSelect: () => show("villages"), active: view === "villages" },
          { icon: Wallet, label: t("home.owed"), value: <span className="whitespace-nowrap md:max-xl:text-2xl">{rupees(todo.money.owed)}</span>, note: t("home.owedNote", { farmers: todo.money.farmers, late: todo.money.late }), href: "/office/khata" },
        ]}
      />
      <div className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid min-w-0 content-start gap-8">
          <RightNow today={today} />
          <HomeTable today={today} villages={villages} view={view} onView={setView} />
        </div>
        <div className="max-xl:order-first"><TodayList first={todo} /></div>
      </div>
    </div>
  );
}
