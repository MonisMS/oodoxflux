"use client";
import { ClipboardCheck, MessageCircleWarning } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { When } from "@/components/When";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import type { ReviewRow, ReviewState } from "@/shared/schemas/review";
import { useName } from "../board/parts";
import { Problem, useErrorText } from "../khata/parts";

const STATES: ReviewState[] = ["disputed", "waiting", "agreed"];

/** Finished jobs on their way to a bill: disputed, waiting for the farmer, or agreed. */
export function ReviewList() {
  const { t } = useTranslation();
  const name = useName();
  const errorText = useErrorText();
  const [tab, setTab] = useState<ReviewState>("disputed");
  const list = useQuery({ queryKey: ["khata", "review"], queryFn: () => call<ReviewRow[]>("/api/review"), refetchInterval: 10_000 });
  const of = (state: ReviewState) => (list.data ?? []).filter((job) => job.state === state);
  return (
    <div className="grid gap-4">
      <header>
        <h1 className="text-2xl font-bold">{t("menu.review")}</h1>
        <p className="text-muted">{t("review.intro")}</p>
      </header>
      <div className="flex flex-wrap gap-2" role="group" aria-label={t("menu.review")}>
        {STATES.map((state) => (
          <button key={state} type="button" aria-pressed={tab === state} onClick={() => setTab(state)} className={`min-h-12 rounded-xl border px-4 font-medium ${tab === state ? "border-brand-600 bg-brand-100" : "border-line bg-surface"}`}>
            {t(`review.tab.${state}`)}{list.data && ` (${of(state).length})`}
          </button>
        ))}
      </div>
      {list.isPending && <p>{t("jobs.loading")}</p>}
      <Problem text={list.isError ? errorText(list.error) : undefined} />
      {list.data && of(tab).length === 0 && <p className={`${ui.card} p-6`}>{t(`review.none.${tab}`)}</p>}
      <ul className="grid gap-3 xl:grid-cols-2">
        {of(tab).map((job) => (
          <li key={job.id}>
            <Link href={`/office/review/${job.id}`} className={`${ui.card} flex flex-wrap items-center justify-between gap-3 p-4 hover:bg-brand-50`}>
              <span className="grid gap-1">
                <strong className="flex items-center gap-2 text-lg">{job.state==="disputed"?<MessageCircleWarning className="text-danger"/>:<ClipboardCheck className="text-brand-600"/>}{job.farmerName}</strong>
                <span className="text-sm text-muted">
                  {[name(job.villageName, job.villageNameHi), name(job.serviceName, job.serviceNameHi), job.fieldLabel, job.machineCode].filter(Boolean).join(", ")} · <When at={job.doneAt} />
                </span>
                {job.state === "disputed" && (
                  <span className="text-sm font-medium text-danger">{t(`review.about.${job.about ?? "other"}`)}{job.note && `: ${job.note}`}</span>
                )}
                {job.acresWarning && <span className="text-sm font-medium text-gold-700">{t("khata.jobs.acres", { done: job.acresDone, booked: job.acresBooked })}</span>}
              </span>
              <span className={ui.secondary}>{t(job.state === "disputed" ? "review.settle" : "review.open")}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
