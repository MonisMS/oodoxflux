"use client";
import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge, Section, Paged } from "@/components/kit";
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

/** The farmer has not said yes to the time they have now. */
const toCall = (item: Item) => item.reason !== "REPLACED" && (item.answer === "waiting" || item.answer === "another_time");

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
    <Section title={t("replan.recent")}>
      {problem && <p role="alert" className="mb-3 rounded-lg bg-danger-50 p-3 text-sm text-danger">{problem}</p>}
      {replans.length === 0 && <p className="border-t border-line pt-3 text-muted">{t("replan.noRecent")}</p>}
      {replans.length > 0 && (
        <Paged rows={replans} size={5}>{(page) => (
          <ul className="divide-y divide-line border-y border-line">
            {page.map((r) => (
              <li key={r.id}>
                {/* Only what still needs a call or is still blocked stands open. */}
                <details className="group py-4" open={r.isOpen || r.items.some(toCall)}>
                  <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                    <span className="flex items-start justify-between gap-x-3">
                      <span className="line-clamp-3 flex-1 font-medium">{`${t(`replan.cause.${r.cause}`)}: ${r.what}`}</span>
                      {r.isOpen && <Badge tone="warn">{t("replan.open")}</Badge>}
                      <ChevronDown aria-hidden size={17} className="mt-0.5 shrink-0 text-muted group-open:rotate-180" />
                    </span>
                    <span className="block text-sm text-muted"><When at={r.startsAt} /> – <When at={r.endsAt} /></span>
                    <span className="block text-sm text-muted">
                      {t("replan.jobs", { count: r.items.length })}
                      {r.items.some(toCall) && <> · <strong className="font-semibold text-gold-700">{t("replan.toCall", { count: r.items.filter(toCall).length })}</strong></>}
                    </span>
                  </summary>
                {r.items.length > 0 && (
                  <Paged rows={r.items} size={5}>{(page) => (
                    <ul className="mt-2 grid gap-2">
                      {page.map((i) => (
                        <li key={i.bookingId} className="text-sm">
                          <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                            <span>{`#${i.bookingId} `}<Link href={`/office/farmers/${i.farmerId}`} className="font-medium hover:underline pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center">{i.farmerName}</Link></span>
                            <a className="inline-flex items-center text-muted underline underline-offset-2 hover:text-ink pointer-coarse:min-h-11" href={`tel:+91${i.farmerPhone}`}>{i.farmerPhone}</a>
                          </span>
                          <span className="block text-muted pointer-coarse:-mt-2">
                            {i.newStartsAt && <><When at={i.newStartsAt} /> · </>}
                            <span className={i.answer === "accepted" ? "text-brand-700" : i.reason === "REPLACED" || (i.result === "moved" && !i.answer) ? "text-muted" : i.answer === "another_time" ? "text-danger" : "text-gold-700"}>{t(outcome(i))}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}</Paged>
                )}
                {r.isOpen && <button type="button" className={`${ui.secondary} mt-3 px-3! pointer-fine:min-h-9!`} disabled={busy} onClick={() => end(r.id)}>{t(`replan.end.${r.cause}`)}</button>}
                </details>
              </li>
            ))}
          </ul>
        )}</Paged>
      )}
    </Section>
  );
}
