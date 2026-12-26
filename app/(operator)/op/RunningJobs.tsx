"use client";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import type { runningJobs } from "@/server/scheduling/stop-job";
import { other } from "./parts";

/** Jobs running now, with the way to report a breakdown. */
export function RunningJobs({ jobs }: { jobs: Awaited<ReturnType<typeof runningJobs>> }) {
  const { t, i18n } = useTranslation();
  const hi = i18n.language === "hi";
  return jobs.map((job) => (
    <section key={job.id} className="mb-5 border-b border-line pb-5 text-[1.0625rem]">
      <p className="font-medium text-info">{t("stop.running")}</p>
      <h2 className="mt-1 text-xl">{job.farmerName}</h2>
      <p className="text-muted">{`${(hi && job.serviceNameHi) || job.serviceName}, ${job.field}, ${(hi && job.villageNameHi) || job.villageName}`}</p>
      <Link href={`/op/jobs/${job.id}/breakdown`} className={`${other} mt-4 w-full`}>{t("stop.broke")}</Link>
    </section>
  ));
}
