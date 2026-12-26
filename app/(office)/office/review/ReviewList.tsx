"use client";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { useUrlTab } from "@/lib/useUrlTab";
import { Empty, PageHeader, Tabs, Paged } from "@/components/kit";
import { When } from "@/components/When";
import { call } from "@/lib/api-client";
import type { ReviewRow, ReviewState } from "@/shared/schemas/review";
import { useName } from "../board/parts";
import { Problem, useErrorText } from "../khata/parts";

const STATES: ReviewState[] = ["disputed", "waiting", "agreed"];

/** Finished jobs on their way to a bill: disputed, waiting for the farmer, or agreed. */
export function ReviewList() {
  const { t } = useTranslation();
  const name = useName();
  const errorText = useErrorText();
  const [tab, setTab] = useUrlTab("show", STATES, "disputed");
  const list = useQuery({ queryKey: ["khata", "review"], queryFn: () => call<ReviewRow[]>("/api/review"), refetchInterval: 10_000 });
  const of = (state: ReviewState) => (list.data ?? []).filter((job) => job.state === state);
  const jobs = of(tab);
  const toCheck = jobs.some((job) => job.state === "disputed" || job.acresWarning || !job.complete);
  return (
    <div className="grid gap-6">
      <PageHeader title={t("menu.review")} note={t("review.intro")} />
      <Tabs
        label={t("menu.review")}
        value={tab}
        items={STATES.map((state) => ({ value: state, label: t(`review.tab.${state}`), count: list.data && of(state).length }))}
        onSelect={setTab}
      />
      {list.isPending && <p className="text-muted">{t("jobs.loading")}</p>}
      <Problem text={list.isError ? errorText(list.error) : undefined} />
      {list.data && jobs.length === 0 && <Empty>{t(`review.none.${tab}`)}</Empty>}
      {jobs.length > 0 && (
        <Paged key={tab} rows={jobs}>{(page) => (
          <table className="data">
            <thead>
              <tr>
                <th>{t("home.farmer")}</th>
                {tab === "waiting" && <th>{t("auth.phone")}</th>}
                <th>{t("home.work")}</th>
                <th>{t("jobs.machine")}</th>
                <th>{t("review.done")}</th>
                {toCheck && <th className="w-1/3">{t("review.problem")}</th>}
                <th><span className="sr-only">{t("replan.action")}</span></th>
              </tr>
            </thead>
            <tbody>
              {page.map((job) => (
                <tr key={job.id} className="linked">
                  <td>
                    <Link href={`/office/review/${job.id}`} className="whole font-medium">{job.farmerName}</Link>
                    <span className="block text-sm text-muted">{name(job.villageName, job.villageNameHi)}</span>
                  </td>
                  {tab === "waiting" && <td><a href={`tel:+91${job.farmerPhone}`} className="relative z-10 inline-flex items-center whitespace-nowrap underline-offset-2 hover:underline max-md:underline pointer-coarse:min-h-11">{job.farmerPhone}</a></td>}
                  <td>
                    {name(job.serviceName, job.serviceNameHi)}
                    {job.fieldLabel && <><span className="md:hidden">, </span><span className="text-sm text-muted md:block">{job.fieldLabel}</span></>}
                    <span className="block md:hidden">{job.machineCode} · <When at={job.doneAt} /></span>
                  </td>
                  <td className="wide-only whitespace-nowrap">{job.machineCode}</td>
                  <td className="wide-only whitespace-nowrap"><When at={job.doneAt} /></td>
                  {toCheck && (
                    <td className="text-sm">
                      {job.state === "disputed" && <span className="block text-danger">{t(`review.about.${job.about ?? "other"}`)}{job.note && `: ${job.note}`}</span>}
                      {job.acresWarning && <span className="block text-gold-700">{t("khata.jobs.acres", { done: job.acresDone, booked: job.acresBooked })}</span>}
                      {!job.complete && <span className="block text-gold-700">{t("review.partOpen")}</span>}
                    </td>
                  )}
                  <td className="num end whitespace-nowrap text-sm font-semibold">
                    {job.state === "agreed" && job.complete
                      ? <Link href={`/office/khata/${job.farmerId}`} className="relative z-10 inline-flex items-center text-brand-700 hover:underline pointer-coarse:min-h-11">{t("review.toBill")}</Link>
                      : <span className="text-brand-700">{t(job.state === "disputed" ? "review.settle" : "review.open")}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}</Paged>
      )}
    </div>
  );
}
