import { getLanguage } from "@/lib/language";
import en from "@/locales/en.json";
import hi from "@/locales/hi.json";
import { api } from "@/server/api";
import { businessReport } from "@/server/business";
import { csvResponse } from "@/server/csv";
import { getDb } from "@/server/db";
import { periodSchema } from "@/shared/schemas/business";

/** The owner's numbers for the chosen period, one machine on each line, with the same total as the screen. */
export const GET = api(["owner"], async ({ request }) => {
  const text = (await getLanguage()) === "hi" ? hi.excel : en.excel;
  const report = await businessReport(getDb(), periodSchema.parse(new URL(request.url).searchParams.get("period")));
  // The partner column is there only when a partner's machine worked.
  const shared = report.machines.some((m) => Number(m.partner) > 0);
  const only = <T,>(cell: T) => (shared ? [cell] : []);
  const line = (name: string, income: string, cost: string) => [name, "", null, null, null, Number(income), null, null, null, ...only(null), Number(cost), null];
  return csvResponse(`dharti-machines-${report.from}-to-${report.to}`, [
    [text.machine, text.type, text.daysWorked, text.hours, text.jobs, text.income, text.diesel, text.repairs, text.otherCost, ...only(text.partner), text.cost, text.left],
    ...report.machines.map((m) => {
      const cost = [m.diesel, m.repairs, m.other, m.partner].reduce((sum, amount) => sum + Math.round(Number(amount) * 100), 0) / 100;
      return [m.code, m.type, m.daysWorked, m.hours, m.jobs, Number(m.income), Number(m.diesel), Number(m.repairs), Number(m.other), ...only(Number(m.partner)), cost, Number(m.left)];
    }),
    line(text.tools, report.toolIncome, "0"),
    line(text.otherIncome, report.otherIncome, "0"),
    line(text.pay, "0", report.operatorPay),
    line(text.shared, "0", report.otherCost),
    [...line(text.total, report.income, report.cost).slice(0, -1), Number(report.left)],
  ]);
});
