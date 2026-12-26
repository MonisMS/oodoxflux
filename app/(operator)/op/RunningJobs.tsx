"use client";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { ui } from "@/lib/ui";
import type { runningJobs } from "@/server/scheduling/stop-job";

/** Jobs running now, with the way to report a breakdown. */
export function RunningJobs({ jobs }: { jobs: Awaited<ReturnType<typeof runningJobs>> }) {
  const { t, i18n } = useTranslation();
  const hi = i18n.language === "hi";
  return jobs.map((job) => (
    <section key={job.id} className={`${ui.card} mb-4 p-5`}>
      <p className="text-sm font-medium text-brand-700">{t("stop.running")}</p>
      <h2 className="mt-1 text-xl font-bold">{job.farmerName}</h2>
      <p className="text-muted">{`${(hi && job.serviceNameHi) || job.serviceName}, ${job.field}, ${(hi && job.villageNameHi) || job.villageName}`}</p>
      <Link href={`/op/jobs/${job.bookingId}/breakdown`} className={`${ui.secondary} mt-4 min-h-14 w-full text-base`}>{t("stop.broke")}</Link>
    </section>
  ));
}
