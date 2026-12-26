"use client";
import { Banknote, Receipt, PiggyBank, Wallet } from "lucide-react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { ui } from "@/lib/ui";
import { dateText } from "@/shared/dates";
import { fromPaise, rupees, toPaise } from "@/shared/money";
import { PERIODS, type BusinessReport, type MachineMoney } from "@/shared/schemas/business";

/** The owner's numbers. Also shown on a shared link, so nothing here may name a farmer. */
export function BusinessView({ report, path }: { report: BusinessReport; path: string }) {
  const { t, i18n } = useTranslation();
  const day = (value: string) => dateText(new Date(`${value}T12:00:00+05:30`), i18n.language);
  const highest = Math.max(...report.machines.map((machine) => Number(machine.income)), 1);
  const mostOwed = Math.max(...report.owed.villages.map((village) => Number(village.amount)), 1);
  // D8: Exclude pulled implements (RV/SD/SR) from the idle engine-machine alert list.
  const idle = report.machines.filter((machine) => !machine.pulled && machine.daysWorked === 0);
  const pulled = report.machines.filter((machine) => machine.pulled);
  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t("business.title")}</h1>
          <p className="mt-1 text-muted">{report.season ? `${report.season}: ` : ""}{report.from === report.to ? day(report.to) : `${day(report.from)} – ${day(report.to)}`}</p>
        </div>
        <nav className="flex flex-wrap gap-2" aria-label={t("business.period")}>
          {PERIODS.map((period) => (
            <Link key={period} href={`${path}?period=${period}`} scroll={false} aria-current={period === report.period ? "true" : undefined}
              className={`${ui.secondary} aria-[current=true]:bg-brand-600 aria-[current=true]:text-white`}>{t(`business.${period}`)}</Link>
          ))}
        </nav>
      </header>

      <dl className="money-grid grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile icon={Banknote} label={t("business.income")} help={t("business.incomeHelp")} amount={report.income} />
        <Tile icon={Receipt} label={t("business.cost")} help={t("business.costHelp")} amount={report.cost} />
        <Tile icon={PiggyBank} label={t("business.left")} help={t("business.leftHelp")} amount={report.left} />
        <Tile icon={Wallet} label={t("business.received")} help={t("business.receivedHelp")} amount={report.received} />
      </dl>

      <section className={`${ui.card} p-4 sm:p-6`}>
        <h2 className="text-lg font-bold">{t("business.machines")}</h2>
        <p className="text-sm text-muted">{t("business.pulled")}</p>
        <div className="mt-3 overflow-x-auto">
          <table className="finance w-full min-w-[44rem] text-sm">
            <thead className="text-left text-muted">
              <tr>
                <th className="py-2 pr-3 font-medium">{t("business.machine")}</th>
                <th className="w-2/5 py-2 pr-3 font-medium">{t("business.income")}</th>
                <th className="py-2 pr-3 text-right font-medium">{t("business.cost")}</th>
                <th className="py-2 pr-3 text-right font-medium">{t("business.left")}</th>
                <th className="py-2 text-right font-medium">{t("business.busy")}</th>
              </tr>
            </thead>
            <tbody>{report.machines.map((machine) => <MachineRow key={machine.code} machine={machine} highest={highest} days={report.days} />)}</tbody>
            <tfoot className="border-t-2 border-line">
              <Extra label={t("business.tools")} income={report.toolIncome} />
              {Number(report.otherIncome) > 0 && <Extra label={t("business.otherIncome")} income={report.otherIncome} />}
              <Extra label={t("business.payOverhead")} cost={report.operatorPay} />
              <Extra label={t("business.shared")} cost={report.otherCost} />
              <Extra label={t("business.total")} income={report.income} cost={report.cost} left={report.left} strong />
            </tfoot>
          </table>
        </div>
      </section>

      {(toPaise(report.emiCost) > BigInt(0) || report.emiOverdueCount > 0) && (
        <section className={`${ui.card} p-4 sm:p-6`}>
          <h2 className="text-lg font-bold">{t("business.emiTitle")}</h2>
          <dl className="mt-2 grid gap-2 sm:grid-cols-2">
            <div>
              <dt className="text-sm text-muted">{t("business.emiPaidPeriod")}</dt>
              <dd className="text-xl font-bold">{rupees(report.emiCost)}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted">{t("business.emiOverdueLabel", { count: report.emiOverdueCount })}</dt>
              <dd className={`text-xl font-bold ${report.emiOverdueCount > 0 ? "text-danger" : ""}`}>{rupees(report.emiOverdueAmount)}</dd>
            </div>
          </dl>
          <p className="mt-2 text-xs text-muted">{t("business.emiSeparateNote")}</p>
        </section>
      )}

      <section className={`${ui.card} p-4 sm:p-6`}>
        <h2 className="text-lg font-bold">{t("business.idle", { count: idle.length })}</h2>
        <p className="mt-1">{idle.length === 0 ? t("business.noneIdle") : idle.map((machine) => (machine.status === "under_repair" ? `${machine.code} (${t("machines.broken")})` : machine.code)).join(", ")}</p>
        {pulled.length > 0 && (
          <p className="mt-2 text-xs text-muted">{t("business.pulledNote", { count: pulled.length })}</p>
        )}
      </section>

      <section className={`${ui.card} p-4 sm:p-6`}>
        <h2 className="text-lg font-bold">{t("business.owed")}</h2>
        <p className="text-sm text-muted">{t("business.owedNow", { count: report.owed.farmers, amount: rupees(report.owed.total) })}</p>
        <ul className="mt-3 grid gap-x-8 md:grid-cols-2">
          {report.owed.villages.map((village) => (
            <li key={village.name} className="border-b border-line py-2 text-sm">
              <span className="flex justify-between gap-3">
                <span>{(i18n.language === "hi" && village.nameHi) || village.name} <span className="text-muted">({village.farmers})</span></span>
                <strong>{rupees(village.amount)}</strong>
              </span>
              <Bar share={Number(village.amount) / mostOwed} />
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

function Tile({ label, help, amount, icon:Icon }: { icon: typeof Wallet; label: string; help: string; amount: string }) {
  return (
    <div className={`${ui.card} p-4`}>
      <dt className="flex items-center justify-between gap-1 text-sm font-semibold">{label}<Icon size={19}/></dt>
      <dd className={`mt-1 text-xl font-bold sm:text-2xl ${toPaise(amount) < BigInt(0) ? "text-danger" : ""}`}>{rupees(amount)}</dd>
      <dd className="mt-1 text-xs text-muted">{help}</dd>
    </div>
  );
}

/** The number is always written beside it, so the bar is only for comparing. */
const Bar = ({ share }: { share: number }) => (
  <span aria-hidden className="mt-1 block h-2"><span className="block h-2 rounded-r bg-brand-600" style={{ width: `${Math.max(share, 0) * 100}%` }} /></span>
);

function MachineRow({ machine, highest, days }: { machine: MachineMoney; highest: number; days: number }) {
  const { t } = useTranslation();
  const incomePaise = toPaise(machine.income);
  const income = Number(machine.income);
  const parts = ([["diesel", machine.diesel], ["repairs", machine.repairs], ["other", machine.other]] as const).filter(([, amount]) => toPaise(amount) > BigInt(0));
  const cost = fromPaise(parts.reduce((sum, [, amount]) => sum + toPaise(amount), BigInt(0)));
  return (
    <tr className="border-t border-line align-top">
      <td data-title={t("business.machine")} className="py-2 pr-3"><strong>{machine.code}</strong><span className="block text-xs text-muted">{machine.type}</span></td>
      <td data-title={t("business.income")} className="py-2 pr-3">{machine.pulled && incomePaise === BigInt(0) ? <span className="text-muted">{t("business.onTractor")}</span> : <>{rupees(machine.income)}{incomePaise > BigInt(0) && <Bar share={income / highest} />}</>}</td>
      <td data-title={t("business.cost")} className="py-2 pr-3 text-right">{rupees(cost)}<span className="block text-xs text-muted">{parts.map(([name, amount]) => `${t(`business.costs.${name}`)} ${rupees(amount)}`).join(", ")}</span></td>
      <td data-title={t("business.left")} className={`py-2 pr-3 text-right font-semibold ${toPaise(machine.left) < BigInt(0) ? "text-danger" : ""}`}>{rupees(machine.left)}</td>
      <td data-title={t("business.busy")} className="py-2 text-right">{machine.daysWorked === 0 ? <span className="font-semibold text-gold-700">{t("business.satIdle")}</span> : t("business.daysOf", { worked: machine.daysWorked, days })}<span className="block text-xs text-muted">{machine.hours > 0 && t("business.hours", { hours: machine.hours })}</span></td>
    </tr>
  );
}

function Extra({ label, income, cost, left, strong }: { label: string; income?: string; cost?: string; left?: string; strong?: boolean }) {
  const { t }=useTranslation();
  return (
    <tr className={strong ? "border-t border-line text-base font-bold" : ""}>
      <td data-title={t("business.machine")} className="py-2 pr-3">{label}</td>
      <td data-title={t("business.income")} className="py-2 pr-3">{income !== undefined && rupees(income)}</td>
      <td data-title={t("business.cost")} className="py-2 pr-3 text-right">{cost !== undefined && rupees(cost)}</td>
      <td data-title={t("business.left")} className={`py-2 pr-3 text-right ${left !== undefined && toPaise(left) < BigInt(0) ? "text-danger" : ""}`}>{left !== undefined && rupees(left)}</td>
      <td data-title={t("business.busy")} />
    </tr>
  );
}
