"use client";
import { useQuery } from "@tanstack/react-query";
import { CalendarCheck, ChevronRight, CloudOff, Smartphone, Wallet } from "lucide-react";
import { AccountsWaiting } from "@/components/AccountsWaiting";
import { CalendarDate } from "@/components/CalendarDate";
import { InstallButton } from "@/components/InstallApp";
import { Badge, Empty, PageHeader, Paged, Tabs } from "@/components/kit";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { loadJobs, saveForLater, stageOf, useOutbox } from "@/lib/offline/store";
import { ui } from "@/lib/ui";
import { useUrlTab } from "@/lib/useUrlTab";
import { dateText, fromIndia, indiaDay, timeText } from "@/shared/dates";
import type { JobSummary } from "@/shared/schemas/jobs";
import { CallOffice, JobFacts, next, Note, other, Problem, Reach, STAGE_TONE, useProblemText } from "./parts";

type Tab = "today" | "agree" | "next";
const TABS: Tab[] = ["today", "agree", "next"];
/** `waiting`: some of its work is still only on this phone. */
type Row = JobSummary & { waiting?: boolean };

const never = () => () => {};

export function MyJobs({ today: whenLoaded }: { today: string }) {
  const { t, i18n } = useTranslation();
  // Without signal this page comes from the phone and may be from yesterday, so the phone says which day it is.
  const today = useSyncExternalStore(never, () => indiaDay(new Date()), () => whenLoaded);
  const { entries } = useOutbox();
  const [keptAll, setKeptAll] = useState(false);
  const problemText = useProblemText();
  const jobs = useQuery({ queryKey: ["jobs", today], queryFn: () => loadJobs(today), refetchOnMount: "always", networkMode: "always", retry: false });
  const list = jobs.data?.value.jobs.map((job) => ({ ...job, stage: stageOf(job), waiting: entries.some((entry) => entry.jobId === job.id) }));
  /** The job being worked on, or else the next one to start. */
  const now = list?.find((job) => job.stage === "started") ?? list?.find((job) => job.stage === "scheduled");
  const lists: Record<Tab, Row[]> = {
    today: list?.filter((job) => job !== now && job.stage !== "finished") ?? [],
    agree: list?.filter((job) => job.stage === "finished") ?? [],
    next: jobs.data?.value.next ?? [],
  };
  const tabs = TABS.filter((each) => lists[each].length > 0);
  const [tab, setTab] = useUrlTab<Tab>("show", tabs, tabs[0] ?? "today");
  const savedAt = jobs.data?.savedAt;
  const fresh = jobs.data?.savedAt === null ? jobs.data.value.jobs : undefined;
  useEffect(() => {
    if (fresh) void saveForLater(fresh, indiaDay(fromIndia(today, 36))).then(setKeptAll);
  }, [fresh, today, i18n.language]);
  return (
    <div className="mx-auto grid max-w-xl gap-5 lg:max-w-none">
      <PageHeader title={t("jobs.title")} note={<CalendarDate day={today} />} actions={<Link href="/op/account" className={`${ui.secondary} lg:hidden`}><Wallet aria-hidden className="size-4" /> {t("menu.myAccount")} <AccountsWaiting /></Link>} />
      {savedAt && <Note tone="warn">{t("offline.copyFrom", { time: timeText(new Date(savedAt), i18n.language) })}</Note>}
      {jobs.isPending && <p className="text-[1.0625rem] text-muted">{t("jobs.loading")}</p>}
      {jobs.isError && (
        <>
          <Problem text={problemText(jobs.error)} />
          <button type="button" className={other} onClick={() => void jobs.refetch()}>
            {t("jobs.retry")}
          </button>
        </>
      )}
      {list?.length === 0 && <Empty icon={CalendarCheck}><p className="text-[1.0625rem]">{t("jobs.none")}</p></Empty>}
      <div className="grid gap-5 xl:grid-cols-[26rem_minmax(0,1fr)] xl:items-start xl:gap-10">
        {now && (
          <article data-stage={now.stage} className={`${ui.card} grid gap-4 p-4 sm:p-5`}>
            <JobFacts job={now} />
            {now.waiting && <NotSent />}
            <Reach job={now} />
            <Link href={`/op/jobs/${now.id}`} className={next}>{t(now.stage === "started" ? "jobs.goOn" : "jobs.open")}</Link>
          </article>
        )}
        {tabs.length > 0 && (
          <div className="grid min-w-0 gap-1">
            <Tabs label={t("jobs.back")} value={tab} onSelect={setTab} items={tabs.map((value) => ({ value, label: t(`jobs.tab.${value}`), count: lists[value].length }))} />
            <Paged key={tab} rows={lists[tab]} size={6}>{(page) => (
              <ul className="divide-y divide-line border-b border-line">
                {page.map((job) => <JobRow key={job.id} job={job} today={today} />)}
              </ul>
            )}</Paged>
          </div>
        )}
      </div>
      {keptAll && !savedAt && <p className="flex items-start gap-2 text-base text-muted"><Smartphone aria-hidden size={18} className="mt-1 shrink-0" />{t("offline.ready")}</p>}
      <CallOffice />
      <InstallButton />
    </div>
  );
}

function NotSent() {
  const { t } = useTranslation();
  return <p className="flex items-center gap-2 text-[1.0625rem] font-medium text-gold-700"><CloudOff aria-hidden size={18} className="shrink-0" />{t("offline.badge")}</p>;
}

/** One job in a list. The whole row opens it. */
function JobRow({ job, today }: { job: Row; today: string }) {
  const { t, i18n } = useTranslation();
  const hindi = i18n.language === "hi";
  const starts = new Date(job.startsAt);
  return (
    <li>
      <Link href={`/op/jobs/${job.id}`} data-stage={job.stage} className="flex min-h-18 items-center gap-3 rounded-lg py-3 hover:bg-canvas">
        <span className="w-20 shrink-0 text-[1.0625rem] font-semibold whitespace-nowrap">
          {timeText(starts, i18n.language)}
          {indiaDay(starts) !== today && <span className="block text-base font-normal text-muted">{dateText(starts, i18n.language)}</span>}
        </span>
        <span className="grid min-w-0 flex-1 gap-0.5">
          <span className="text-[1.0625rem] font-medium">{job.farmerName}, {(hindi && job.villageNameHi) || job.villageName}</span>
          <span className="text-base text-muted">{(hindi && job.serviceNameHi) || job.serviceName}</span>
          {job.stage !== "scheduled" && job.stage !== "finished" && <span><Badge tone={STAGE_TONE[job.stage]}>{t(`jobs.stage.${job.stage}`)}</Badge></span>}
          {job.waiting && <NotSent />}
        </span>
        <ChevronRight aria-hidden className="size-5 shrink-0 text-muted" />
      </Link>
    </li>
  );
}
