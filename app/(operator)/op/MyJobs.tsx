"use client";
import { useQuery } from "@tanstack/react-query";
import { CalendarCheck, ArrowRight, CloudOff, Smartphone } from "lucide-react";
import { CalendarDate } from "@/components/CalendarDate";
import { InstallButton } from "@/components/InstallApp";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { loadJobs, saveForLater, stageOf, useOutbox } from "@/lib/offline/store";
import { ui } from "@/lib/ui";
import { fromIndia, indiaDay, timeText } from "@/shared/dates";
import { JobFacts, Problem, useProblemText } from "./parts";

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
  const next = jobs.data?.value.next ?? [];
  const savedAt = jobs.data?.savedAt;
  const fresh = jobs.data?.savedAt === null ? jobs.data.value.jobs : undefined;
  useEffect(() => {
    if (fresh) void saveForLater(fresh, indiaDay(fromIndia(today, 36))).then(setKeptAll);
  }, [fresh, today, i18n.language]);
  return (
    <div className="mx-auto grid max-w-xl gap-4">
      <header><h1 className="text-2xl font-bold">{t("jobs.title")}</h1><p className="text-muted"><CalendarDate day={today}/></p>
        {savedAt && <p className="mt-1 text-base text-gold-700">{t("offline.copyFrom", { time: timeText(new Date(savedAt), i18n.language) })}</p>}
      </header>
      {jobs.isPending && <p className="text-lg">{t("jobs.loading")}</p>}
      {jobs.isError && (
        <>
          <Problem text={problemText(jobs.error)} />
          <button type="button" className={ui.secondary} onClick={() => void jobs.refetch()}>
            {t("jobs.retry")}
          </button>
        </>
      )}
      {list?.length === 0 && <p className={`${ui.card} grid justify-items-center gap-4 p-8 text-lg`}><CalendarCheck size={48} strokeWidth={1.5} className="text-brand-600"/>{t("jobs.none")}</p>}
      {list?.map((job) => (
        <article key={job.id} data-stage={job.stage} className={`${ui.card} grid gap-4 border-l-4 border-l-brand-600 p-4 data-[stage=started]:border-l-gold data-[stage=disputed]:border-l-danger`}>
          <JobFacts job={job} />
          {job.waiting && <p className="flex items-center gap-2 font-semibold text-gold-700"><CloudOff aria-hidden size={18}/>{t("offline.badge")}</p>}
          <Link href={`/op/jobs/${job.id}`} className={`${ui.primary} min-h-14 text-lg`}>
            {t("jobs.open")}<ArrowRight size={20}/>
          </Link>
        </article>
      ))}
      {next.length > 0 && (
        <section className="grid gap-4">
          <h2 className="text-xl font-bold">{t("jobs.next")}</h2>
          {next.map((job) => (
            <article key={job.id} className={`${ui.card} grid gap-4 p-4`}>
              <JobFacts job={job} />
              <Link href={`/op/jobs/${job.id}`} className={`${ui.secondary} min-h-14 text-lg`}>{t("jobs.open")}<ArrowRight size={20}/></Link>
            </article>
          ))}
        </section>
      )}
      {keptAll && !savedAt && <p className="flex items-center gap-2 text-base text-muted"><Smartphone aria-hidden size={18} className="shrink-0"/>{t("offline.ready")}</p>}
      <InstallButton />
    </div>
  );
}
