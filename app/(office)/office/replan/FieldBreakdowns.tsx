"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useTranslation } from "react-i18next";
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
    <section className="mb-6 rounded-2xl border border-gold bg-gold-50 p-4 sm:p-6">
      <h2 className="text-lg font-bold">{t("stop.broken")}</h2>
      {problem && <p role="alert" className="mt-2 rounded-xl bg-danger-50 p-3 text-sm text-danger">{problem}</p>}
      <ul className="mt-3 grid gap-3">
        {breakdowns.map((b) => (
          <li key={b.machineId} className={`${ui.card} p-4`}>
            <p className="font-semibold">{`${b.code}: ${b.note}`}</p>
            <p className="text-sm text-muted">{`${b.farmerName}, ${b.villageName}, `}<When at={b.reportedAt} />{", "}<a className="text-brand-700 underline" href={`tel:+91${b.farmerPhone}`}>{b.farmerPhone}</a></p>
            <p className="mt-2 text-sm">
              {`${t("stop.rest")} (#${b.nextBookingId}): `}
              {b.nextStartsAt ? <><When at={b.nextStartsAt} />{` (${b.nextMachines.join(", ")})`}</> : t("stop.waiting")}
            </p>
            {b.laterJobs > 0 && <p className="mt-1 text-sm font-medium text-gold-700">{t("stop.later", { count: b.laterJobs })}</p>}
            <div className="mt-3 flex flex-wrap gap-3">
              {b.laterJobs > 0 && <Link href={`/office/replan?machine=${b.machineId}`} className={ui.secondary}>{t("stop.moveLater")}</Link>}
              <button type="button" className={ui.secondary} disabled={busy} onClick={() => repaired(b.machineId)}>{t("stop.repaired")}</button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
