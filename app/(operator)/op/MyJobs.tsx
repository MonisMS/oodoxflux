"use client";
import { useQuery } from "@tanstack/react-query";
import { CalendarCheck, ArrowRight } from "lucide-react";
import { CalendarDate } from "@/components/CalendarDate";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import type { JobSummary } from "@/shared/schemas/jobs";
import { JobFacts, Problem, useProblemText } from "./parts";

export function MyJobs({ today }: { today: string }) {
  const { t } = useTranslation();
  const problemText = useProblemText();
  const jobs = useQuery({ queryKey: ["jobs", today], queryFn: () => call<{ jobs: JobSummary[] }>(`/api/jobs?date=${today}`), refetchOnMount: "always" });
  return (
    <div className="mx-auto grid max-w-xl gap-4">
      <header><h1 className="text-2xl font-bold">{t("jobs.title")}</h1><p className="text-muted"><CalendarDate day={today}/></p></header>
      {jobs.isPending && <p className="text-lg">{t("jobs.loading")}</p>}
      {jobs.isError && (
        <>
          <Problem text={problemText(jobs.error)} />
          <button type="button" className={ui.secondary} onClick={() => void jobs.refetch()}>
            {t("jobs.retry")}
          </button>
        </>
      )}
      {jobs.data?.jobs.length === 0 && <p className={`${ui.card} grid justify-items-center gap-4 p-8 text-lg`}><CalendarCheck size={48} strokeWidth={1.5} className="text-brand-600"/>{t("jobs.none")}</p>}
      {jobs.data?.jobs.map((job) => (
        <article key={job.id} data-stage={job.stage} className={`${ui.card} grid gap-4 border-l-4 border-l-brand-600 p-4 data-[stage=started]:border-l-gold data-[stage=disputed]:border-l-danger`}>
          <JobFacts job={job} />
          <Link href={`/op/jobs/${job.id}`} className={`${ui.primary} min-h-14 text-lg`}>
            {t("jobs.open")}<ArrowRight size={20}/>
          </Link>
        </article>
      ))}
    </div>
  );
}
