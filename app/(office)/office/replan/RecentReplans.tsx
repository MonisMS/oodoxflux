"use client";
import { Check, ChevronDown, Phone } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Section, Paged } from "@/components/kit";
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

type Replan = Awaited<ReturnType<typeof recentReplans>>[number];
const isActive = (replan: Replan) => replan.isOpen || replan.items.some(toCall);

/** What was re-planned: first what is still blocked or needs a call, and the rest folded away. */
export function RecentReplans({ replans }: { replans: Replan[] }) {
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
  const active = replans.filter(isActive);
  const past = replans.filter((replan) => !isActive(replan));
  const list = (some: Replan[]) => (
    <Paged rows={some} size={5}>{(page) => (
      <ul className="divide-y divide-line border-y border-line">{page.map((replan) => <OneReplan key={replan.id} replan={replan} busy={busy} onEnd={() => void end(replan.id)} />)}</ul>
    )}</Paged>
  );
  return (
    <Section title={t("replan.recent")}>
      {problem && <p role="alert" className="mb-3 rounded-lg bg-danger-50 p-3 text-sm text-danger">{problem}</p>}
      {active.length === 0 && <p className="border-t border-line pt-3 text-muted">{t(past.length > 0 ? "replan.allDone" : "replan.noRecent")}</p>}
      {active.length > 0 && list(active)}
      {past.length > 0 && (
        <details className="group mt-3">
          <summary className="flex w-fit cursor-pointer list-none items-center gap-1.5 py-1.5 text-sm font-medium text-muted hover:text-ink pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
            {t("replan.past", { count: past.length })} <ChevronDown aria-hidden size={16} className="group-open:rotate-180" />
          </summary>
          {list(past)}
        </details>
      )}
    </Section>
  );
}

function OneReplan({ replan, busy, onEnd }: { replan: Replan; busy: boolean; onEnd: () => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const calls = replan.items.filter(toCall);
  const others = replan.items.filter((item) => !toCall(item));
  return (
    <li className="py-3.5">
      <button type="button" aria-expanded={open} disabled={replan.items.length === 0} className="flex w-full items-start justify-between gap-3 text-left" onClick={() => setOpen(!open)}>
        <span className="min-w-0">
          <span className="line-clamp-2 font-semibold">{replan.what}</span>
          <span className="block text-sm text-muted">{t(`replan.cause.${replan.cause}`)} · {t("replan.until")} <When at={replan.endsAt} /></span>
        </span>
        {replan.items.length > 0 && <ChevronDown aria-hidden size={17} className={`mt-1 shrink-0 text-muted ${open ? "rotate-180" : ""}`} />}
      </button>
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm">
          {calls.length > 0 ? <strong className="font-semibold text-gold-700">{t("replan.callsLeft", { calls: calls.length, count: replan.items.length })}</strong>
            : <span className="text-muted">{t("replan.jobs", { count: replan.items.length })}</span>}
        </span>
        {replan.isOpen && <button type="button" className={ui.ghost} disabled={busy} onClick={onEnd}><Check aria-hidden size={16} /> {t(`replan.end.${replan.cause}`)}</button>}
      </div>
      {open && (
        <div className="mt-3 grid gap-2">
          {calls.length > 0 && (
            <Paged rows={calls} size={5}>{(page) => (
              <ul className="grid gap-2">
                {page.map((item) => (
                  <li key={item.bookingId} className="flex items-center justify-between gap-3 text-sm">
                    <span className="min-w-0">
                      <Link href={`/office/farmers/${item.farmerId}`} className="block truncate font-medium hover:underline pointer-coarse:flex pointer-coarse:min-h-11 pointer-coarse:items-center">{item.farmerName}</Link>
                      <span className="block text-muted pointer-coarse:-mt-2">{item.newStartsAt && <When at={item.newStartsAt} />}{item.answer === "another_time" && <span className="block text-danger">{t(outcome(item))}</span>}</span>
                    </span>
                    <a className={`${ui.ghost} shrink-0 tabular-nums`} href={`tel:+91${item.farmerPhone}`} aria-label={`${t("board.callFarmer")}: ${item.farmerName}, ${item.farmerPhone}`}><Phone aria-hidden size={15} /> {item.farmerPhone}</a>
                  </li>
                ))}
              </ul>
            )}</Paged>
          )}
          {others.length > 0 && (
            <details open={calls.length === 0} className="text-sm">
              <summary className="w-fit cursor-pointer py-1 font-medium text-muted hover:text-ink pointer-coarse:py-3">{t("replan.noCall", { count: others.length })}</summary>
              <Paged rows={others} size={5}>{(page) => (
                <ul className="mt-1 grid gap-1.5">
                  {page.map((item) => (
                    <li key={item.bookingId} className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <Link href={`/office/farmers/${item.farmerId}`} className="hover:underline pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center">{item.farmerName}</Link>
                      <span className={item.answer === "accepted" ? "text-brand-700" : "text-muted"}>{t(outcome(item))}</span>
                    </li>
                  ))}
                </ul>
              )}</Paged>
            </details>
          )}
        </div>
      )}
    </li>
  );
}
