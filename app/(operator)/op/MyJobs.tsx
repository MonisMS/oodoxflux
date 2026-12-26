"use client";
import { useQuery } from "@tanstack/react-query";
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
      <h1 className="text-2xl font-bold">{t("jobs.title")}</h1>
      {jobs.isPending && <p className="text-lg">{t("jobs.loading")}</p>}
      {jobs.isError && (
        <>
          <Problem text={problemText(jobs.error)} />
          <button type="button" className={ui.secondary} onClick={() => void jobs.refetch()}>
            {t("jobs.retry")}
          </button>
        </>
      )}
      {jobs.data?.jobs.length === 0 && <p className={`${ui.card} p-6 text-lg`}>{t("jobs.none")}</p>}
      {jobs.data?.jobs.map((job) => (
        <article key={job.id} className={`${ui.card} grid gap-4 p-4`}>
          <JobFacts job={job} />
          <Link href={`/op/jobs/${job.id}`} className={`${ui.primary} min-h-14 text-lg`}>
            {t("jobs.open")}
          </Link>
        </article>
      ))}
    </div>
  );
}
