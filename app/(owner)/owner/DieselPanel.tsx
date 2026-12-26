"use client";
import { useTranslation } from "react-i18next";
import { When } from "@/components/When";
import { ui } from "@/lib/ui";
import type { DieselCheck } from "@/shared/schemas/business";

/** Machines that use more diesel than they usually do. A question to ask, never a verdict: a leak or hard soil looks the same. */
export function DieselPanel({ check }: { check: DieselCheck }) {
  const { t } = useTranslation();
  const high = check.machines.filter((machine) => machine.high);
  const quiet = high.length === 0 && check.close.length === 0;
  return (
    <section className={`${ui.card} p-4 sm:p-6`}>
      <h2 className="text-lg font-bold">{t("diesel.title")}</h2>
      <p className="text-sm text-muted">{t("diesel.help", { fills: check.fills, percent: check.percent })}</p>
      {quiet && <p className="mt-3 font-medium">{t("diesel.fine")}</p>}
      <ul className="mt-3 grid gap-2">
        {high.map((machine) => (
          <li key={machine.code} className="rounded-xl bg-gold-50 p-3 text-gold-700">
            <strong>{t("diesel.high", { code: machine.code })}</strong> {t("diesel.highWhy", { recent: machine.recent, usual: machine.usual })}
          </li>
        ))}
        {check.close.map((pair) => (
          <li key={`${pair.code}-${pair.at}`} className="rounded-xl bg-gold-50 p-3 text-gold-700">
            <strong>{t("diesel.close", { code: pair.code })}</strong> {t("diesel.closeWhy", { first: pair.litresBefore, second: pair.litres, hours: pair.hours, operator: pair.operator })} <When at={pair.at} />
          </li>
        ))}
      </ul>
      <details className="mt-3">
        <summary className="min-h-11 cursor-pointer py-2 font-medium">{t("diesel.all")}</summary>
        <div className="overflow-x-auto">
          <table className="w-full min-w-96 text-sm">
            <thead className="text-left text-muted">
              <tr>
                <th className="py-2 pr-3 font-medium">{t("business.machine")}</th>
                <th className="py-2 pr-3 text-right font-medium">{t("diesel.usual")}</th>
                <th className="py-2 pr-3 text-right font-medium">{t("diesel.recent", { fills: check.fills })}</th>
                <th className="py-2 text-right font-medium">{t("diesel.last")}</th>
              </tr>
            </thead>
            <tbody>
              {check.machines.map((machine) => (
                <tr key={machine.code} className="border-t border-line">
                  <td className="py-2 pr-3"><strong>{machine.code}</strong> <span className="text-muted">{machine.type}</span></td>
                  <td className="py-2 pr-3 text-right">{machine.usual === null ? t("diesel.few") : t("diesel.rate", { n: machine.usual })}</td>
                  <td className={`py-2 pr-3 text-right ${machine.high ? "font-bold text-gold-700" : ""}`}>{machine.recent === null ? "–" : t("diesel.rate", { n: machine.recent })}</td>
                  <td className="py-2 text-right"><When at={machine.lastFill} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
