"use client";
import { ArrowLeft, Printer } from "lucide-react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { ui } from "@/lib/ui";
import { dateText, indiaDay } from "@/shared/dates";
import { fromPaise, rupees, toPaise } from "@/shared/money";
import type { Invoice, KhataFarmer } from "@/shared/schemas/billing";
import type { UpiAccount } from "@/shared/upi";
import { Badge } from "./kit";
import { LanguageToggle } from "./LanguageToggle";
import { Logo } from "./Logo";
import { PayByUpi } from "./PayByUpi";

/** One bill as a page of paper. The browser prints it or saves it as a PDF, so Hindi always comes out right. */
export function BillSheet({ bill, farmer, upi, back, own = false }: { bill: Invoice; farmer: Pick<KhataFarmer, "id" | "name" | "phone" | "villageName" | "villageNameHi" | "due">; upi: UpiAccount | null; back: string; /** The farmer is reading it, on their own phone. */ own?: boolean }) {
  const { t, i18n } = useTranslation();
  const hindi = i18n.language === "hi";
  const day = (value: string) => {
    const at = new Date(value.length > 10 ? value : `${value}T12:00:00+05:30`);
    return `${dateText(at, i18n.language)} ${indiaDay(at).slice(0, 4)}`;
  };
  const unpaid = toPaise(bill.total) - toPaise(bill.paid);
  const left = unpaid > BigInt(0) ? fromPaise(unpaid) : "0.00";
  const late = bill.dueOn < indiaDay(new Date());
  const owes = toPaise(farmer.due) > BigInt(0);
  // Columns that a phone shows under the work instead. Paper always has them.
  const wide = "hidden whitespace-nowrap pr-6 text-right sm:table-cell print:table-cell";
  return (
    <main className="min-h-dvh sm:bg-canvas sm:px-6 sm:pb-12 print:min-h-0 print:bg-white print:p-0">
      <style>{"@page { size: A4; margin: 16mm 15mm; }"}</style>
      <div className="mx-auto flex max-w-[50rem] flex-wrap items-center justify-between gap-2 px-4 py-3 max-sm:border-b max-sm:border-line sm:px-0 sm:py-4 print:hidden">
        <Link href={back} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-muted hover:text-ink"><ArrowLeft size={16} aria-hidden /> {t("bill.back")}</Link>
        <div className="flex flex-wrap items-center gap-1">
          <LanguageToggle />
          <button type="button" className={`${ui.primary} max-sm:px-3`} onClick={() => window.print()}><Printer aria-hidden size={17} className="max-sm:hidden" /> {t("bill.print")}</button>
        </div>
      </div>
      <article className="mx-auto grid max-w-[50rem] gap-8 bg-white px-4 py-6 sm:border sm:border-line sm:p-12 print:max-w-none print:border-0 print:p-0 print:text-black print:[--color-muted:#444]">
        <header className="flex flex-wrap items-start justify-between gap-x-8 gap-y-5">
          <div><Logo /><p className="mt-2 text-sm text-muted">{t("bill.work")}</p></div>
          <div className="sm:text-right print:text-right">
            <h1>{t("bill.title")}</h1>
            <p className="text-muted">{bill.invoiceNo}</p>
            {own && <p className="mt-1 print:hidden"><Badge tone={left === "0.00" ? "good" : late ? "bad" : Number(bill.paid) > 0 ? "warn" : "neutral"}>{t(`khata.bill.${left === "0.00" ? "paid" : late ? "late" : Number(bill.paid) > 0 ? "part" : "unpaid"}`)}</Badge></p>}
          </div>
        </header>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-y border-line-strong py-4 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:gap-x-12 print:grid-cols-[minmax(0,1fr)_auto_auto] print:gap-x-12">
          <div className="col-span-2 sm:col-span-1 print:col-span-1">
            <dt className="text-sm text-muted">{t("bill.to")}</dt>
            <dd className="mt-0.5"><strong className="font-semibold">{farmer.name}</strong><span className="block">{(hindi && farmer.villageNameHi) || farmer.villageName}, {farmer.phone}</span></dd>
          </div>
          <div><dt className="text-sm text-muted">{t("bill.date")}</dt><dd className="mt-0.5 font-medium">{day(bill.issuedOn)}</dd></div>
          <div><dt className="text-sm text-muted">{t("khata.bill.dueOn")}</dt><dd className="mt-0.5 font-medium">{day(bill.dueOn)}</dd></div>
        </dl>
        <table className="w-full">
          <thead>
            <tr className="border-b border-line-strong text-left text-sm text-muted [&_th]:pb-2 [&_th]:font-medium">
              <th className="pr-4">{t("bill.item")}</th><th className={wide}>{t("bill.quantity")}</th>
              <th className={wide}>{t("bill.rate")}</th><th className="text-right">{t("bill.amount")}</th>
            </tr>
          </thead>
          <tbody>
            {bill.lines.map((line) => (
              <tr key={line.id} className="break-inside-avoid border-b border-line align-top">
                <td className="py-3 pr-4">
                  {line.job ? (
                    <>
                      <span className="font-medium">{(hindi && line.job.serviceNameHi) || line.job.serviceName}</span>{line.job.fieldLabel && `, ${line.job.fieldLabel}`}
                      <span className="block text-sm text-muted">
                        {line.job.machineCode}, {day(line.job.doneAt)}.{" "}
                        {line.lineKind === "stuck"
                          ? t("khata.bill.stuck")
                          : line.lineKind === "minimum"
                            ? t("khata.bill.minimum")
                            : `${t("khata.work", { acres: line.job.acres ?? 0, hours: line.job.meterHours })} (${line.job.meterStart} → ${line.job.meterEnd})`}
                      </span>
                    </>
                  ) : <span className="font-medium">{line.description}</span>}
                  <span className="block text-sm sm:hidden print:hidden">{line.quantity} {t(`khata.unit.${line.unit}`)} × {rupees(line.rate)}</span>
                </td>
                <td className={`${wide} py-3`}>{line.quantity} {t(`khata.unit.${line.unit}`)}</td>
                <td className={`${wide} py-3`}>{rupees(line.rate)}</td>
                <td className="whitespace-nowrap py-3 text-right font-medium">{rupees(line.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="grid items-start gap-8 sm:grid-cols-[minmax(0,1fr)_17rem] print:grid-cols-[minmax(0,1fr)_17rem]">
          <dl className="grid gap-2 break-inside-avoid sm:col-start-2 print:col-start-2">
            <Sum label={t("bill.total")} value={rupees(bill.total)} />
            {Number(bill.paid) > 0 && <Sum label={t("khata.paid")} value={rupees(bill.paid)} />}
            <Sum label={t("bill.left")} value={rupees(left)} strong />
            {owes && toPaise(farmer.due) !== toPaise(left) && <Sum label={t("bill.allDue")} value={rupees(farmer.due)} />}
          </dl>
          {upi && owes && <div className="break-inside-avoid max-sm:border-t max-sm:border-line max-sm:pt-6 sm:col-start-1 sm:row-start-1 print:col-start-1 print:row-start-1"><PayByUpi account={upi} farmerId={farmer.id} amount={farmer.due} tap={own} /></div>}
        </div>
        {bill.toolDeposits && bill.toolDeposits.length > 0 && (
          <section className="break-inside-avoid border-t border-line pt-4">
            <h2 className="text-base">{t("bill.depositTitle")}</h2>
            {bill.toolDeposits.map((deposit) => (
              <dl key={deposit.code} className="mt-3 grid max-w-sm gap-1.5 text-sm">
                <Sum label={`${t("bill.depositHeld")}, ${deposit.code}`} value={rupees(deposit.held)} />
                {toPaise(deposit.fromDeposit) > BigInt(0) && <Sum label={t("bill.depositUsed")} value={rupees(deposit.fromDeposit)} />}
                {toPaise(deposit.extra) > BigInt(0) && <Sum label={t("bill.depositShort")} value={rupees(deposit.extra)} />}
                <Sum label={t("bill.depositRefund")} value={rupees(deposit.refunded)} />
              </dl>
            ))}
          </section>
        )}
        <p className="border-t border-line pt-4 text-sm text-muted">{t("khata.bill.noGst")}</p>
      </article>
    </main>
  );
}

const Sum = ({ label, value, strong }: { label: string; value: string; strong?: boolean }) => (
  <div className={`flex items-baseline justify-between gap-4 ${strong ? "border-t border-line-strong pt-2 text-lg font-semibold" : ""}`}><dt className={strong ? "text-base" : "text-muted"}>{label}</dt><dd className="whitespace-nowrap">{value}</dd></div>
);
