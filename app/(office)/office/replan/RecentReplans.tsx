"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { When } from "@/components/When";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import type { recentReplans } from "@/server/scheduling/replan";

type Item = Awaited<ReturnType<typeof recentReplans>>[number]["items"][number];
function outcome(item: Item) {
  if (item.reason === "REPLACED") return "replan.replaced";
  if (item.answer) return `replan.answer.${item.answer}`;
  if (item.result === "moved") return "replan.sameTimeKept";
  return item.reason === "SLOT_TAKEN" ? "replan.slotTaken" : `replan.result.${item.result}`;
}

/** What was re-planned and what each farmer said, so staff know whom to phone. */
export function RecentReplans({ replans }: { replans: Awaited<ReturnType<typeof recentReplans>> }) {
  const { t } = useTranslation();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function end(id: number) {
    setBusy(true);
    setProblem("");
    try {
      await call(`/api/replans/${id}/end`, { body: {} });
      router.refresh();
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      setProblem(error.status === 0 ? t("errors.noConnection") : t(`api.${error.code}`, error.message));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-6">
      <h2 className="text-lg font-bold">{t("replan.recent")}</h2>
      {problem && <p role="alert" className="mt-2 rounded-xl bg-danger-50 p-3 text-sm text-danger">{problem}</p>}
      {replans.length === 0 && <p className="mt-2 text-muted">{t("replan.noRecent")}</p>}
      <ul className="mt-3 grid gap-3">
        {replans.map((r) => (
          <li key={r.id} className={`${ui.card} p-4`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-semibold">{`${t(`replan.cause.${r.cause}`)}: ${r.what}`}</p>
                <p className="text-sm text-muted">
                  <When at={r.startsAt} /> – <When at={r.endsAt} />
                  {r.isOpen && <span className="ml-2 inline-block whitespace-nowrap rounded-full bg-gold-50 px-2 py-0.5 text-gold-700">{t("replan.open")}</span>}
                </p>
              </div>
              {r.isOpen && <button type="button" className={ui.secondary} disabled={busy} onClick={() => end(r.id)}>{t(`replan.end.${r.cause}`)}</button>}
            </div>
            {r.items.length > 0 && (
              <ul className="mt-3 divide-y divide-line border-t border-line">
                {r.items.map((i) => (
                  <li key={i.bookingId} className="flex flex-wrap items-center justify-between gap-x-4 py-1 text-sm">
                    <span>{`#${i.bookingId} ${i.farmerName}`}{i.newStartsAt && <>, <When at={i.newStartsAt} /></>}</span>
                    <span className={`flex items-center gap-3 ${i.answer === "accepted" ? "text-brand-700" : i.reason === "REPLACED" || (i.result === "moved" && !i.answer) ? "text-muted" : i.answer === "another_time" ? "text-danger" : "text-gold-700"}`}>
                      {t(outcome(i))}
                      <a className="inline-flex min-h-11 items-center text-brand-700 underline" href={`tel:+91${i.farmerPhone}`}>{i.farmerPhone}</a>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
