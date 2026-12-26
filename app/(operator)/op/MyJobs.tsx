"use client";
import { useQuery } from "@tanstack/react-query";
import { CalendarCheck, CloudOff, Smartphone, Wallet } from "lucide-react";
import { AccountsWaiting } from "@/components/AccountsWaiting";
import { CalendarDate } from "@/components/CalendarDate";
import { InstallButton } from "@/components/InstallApp";
import { Empty, PageHeader, Paged } from "@/components/kit";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { loadJobs, saveForLater, stageOf, useOutbox } from "@/lib/offline/store";
import { ui } from "@/lib/ui";
import { fromIndia, indiaDay, timeText } from "@/shared/dates";
import { JobFacts, next, Note, other, Problem, useProblemText } from "./parts";

/** One under another on a phone, side by side on a computer. */
const cards = "grid items-start gap-5 lg:grid-cols-2 2xl:grid-cols-3";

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
  const later = jobs.data?.value.next ?? [];
  /** The first job that still needs work gets the green button. */
  const upNext = list?.find((job) => job.stage !== "agreed" && job.stage !== "disputed")?.id;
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
      {Boolean(list?.length) && <div className={cards}>{list!.map((job) => (
        <article key={job.id} data-stage={job.stage} className={`${ui.card} grid gap-4 p-4 sm:p-5`}>
          <JobFacts job={job} />
          {job.waiting && <p className="flex items-center gap-2 text-[1.0625rem] font-medium text-gold-700"><CloudOff aria-hidden size={18} className="shrink-0" />{t("offline.badge")}</p>}
          <Link href={`/op/jobs/${job.id}`} className={job.id === upNext ? next : other}>
            {t("jobs.open")}
          </Link>
        </article>
      ))}</div>}
      {later.length > 0 && (
        <section className="grid gap-4">
          <h2>{t("jobs.next")}</h2>
          <Paged rows={later} size={6}>{(page) => (
            <div className={cards}>
              {page.map((job) => (
                <article key={job.id} className={`${ui.card} grid gap-4 p-4 sm:p-5`}>
                  <JobFacts job={job} />
                  <Link href={`/op/jobs/${job.id}`} className={other}>{t("jobs.open")}</Link>
                </article>
              ))}
            </div>
          )}</Paged>
        </section>
      )}
      {keptAll && !savedAt && <p className="flex items-start gap-2 text-base text-muted"><Smartphone aria-hidden size={18} className="mt-1 shrink-0" />{t("offline.ready")}</p>}
      <InstallButton />
    </div>
  );
}
