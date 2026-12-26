"use client";
import { Check } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Section, Paged } from "@/components/kit";
import { When } from "@/components/When";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import type { fieldBreakdowns } from "@/server/scheduling/stop-job";

/** Machines that broke in a field: what happens to that field, and which later jobs still need another machine. */
export function FieldBreakdowns({ breakdowns }: { breakdowns: Awaited<ReturnType<typeof fieldBreakdowns>> }) {
  const { t } = useTranslation();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function repaired(id: number) {
    setBusy(true);
    setProblem("");
    try {
      await call(`/api/machines/${id}/repaired`, { body: {} });
      router.refresh();
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      setProblem(error.status === 0 ? t("errors.noConnection") : t(`api.${error.code}`, error.message));
    } finally {
      setBusy(false);
    }
  }

  if (breakdowns.length === 0) return null;
  return (
    <Section title={t("stop.broken")}>
      {problem && <p role="alert" className="mb-3 rounded-lg bg-danger-50 p-3 text-sm text-danger">{problem}</p>}
      <Paged rows={breakdowns} size={6}>{(page) => (
        <ul className="divide-y divide-line border-y border-line">
          {page.map((b) => (
            <li key={b.machineId} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-4">
              <div className="flex-[1_1_20rem]">
                <p className="font-medium">{`${b.code}: ${b.note}`}</p>
                <p className="text-sm text-muted">{`${b.farmerName}, ${b.villageName}, `}<When at={b.reportedAt} />{", "}<a className="underline underline-offset-2" href={`tel:+91${b.farmerPhone}`}>{b.farmerPhone}</a></p>
                <p className="mt-1 text-sm">
                  {`${t("stop.rest")} (#${b.nextBookingId}): `}
                  {b.nextStartsAt ? <><When at={b.nextStartsAt} />{` (${b.nextMachines.join(", ")})`}</> : t("stop.waiting")}
                </p>
                {b.laterJobs > 0 && <p className="mt-1 text-sm font-medium text-gold-700">{t("stop.later", { count: b.laterJobs })}</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                {b.laterJobs > 0 && <Link href={`/office/replan?machine=${b.machineId}`} className={ui.quiet}>{t("stop.moveLater")}</Link>}
                <button type="button" className={ui.ghost} disabled={busy} onClick={() => repaired(b.machineId)}><Check aria-hidden size={16} /> {t("stop.repaired")}</button>
              </div>
            </li>
          ))}
        </ul>
      )}</Paged>
    </Section>
  );
}
