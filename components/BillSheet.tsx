"use client";
import { Printer } from "lucide-react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { ui } from "@/lib/ui";
import { dateText } from "@/shared/dates";
import { rupees } from "@/shared/money";
import type { Invoice, KhataFarmer } from "@/shared/schemas/billing";
import type { UpiAccount } from "@/shared/upi";
import { LanguageToggle } from "./LanguageToggle";
import { Logo } from "./Logo";
import { PayByUpi } from "./PayByUpi";

/** One bill as a page of paper. The browser prints it or saves it as a PDF, so Hindi always comes out right. */
export function BillSheet({ bill, farmer, upi, back }: { bill: Invoice; farmer: Pick<KhataFarmer, "id" | "name" | "phone" | "villageName" | "villageNameHi" | "due">; upi: UpiAccount | null; back: string }) {
  const { t, i18n } = useTranslation();
  const hindi = i18n.language === "hi";
  const day = (value: string) => `${dateText(new Date(value.length > 10 ? value : `${value}T12:00:00+05:30`), i18n.language)} ${value.slice(0, 4)}`;
  const left = Math.max(Number(bill.total) - Number(bill.paid), 0);
  const due = Number(farmer.due);
  return (
    <main className="mx-auto grid max-w-3xl gap-4 p-4 print:max-w-none print:p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={back} className="inline-flex min-h-11 items-center font-semibold text-brand-700">← {t("bill.back")}</Link>
        <div className="flex flex-wrap gap-2">
          <LanguageToggle />
          <button type="button" className={ui.primary} onClick={() => window.print()}><Printer aria-hidden className="size-5" /> {t("bill.print")}</button>
        </div>
      </div>
      <article className={`${ui.card} grid gap-5 p-5 sm:p-8 print:rounded-none print:border-0 print:p-0`}>
        <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-brand-600 pb-4">
          <div><Logo /><p className="mt-1 text-sm text-muted">{t("bill.work")}</p></div>
          <div className="text-right">
            <h1 className="text-xl font-bold">{t("bill.title")}</h1>
            <p className="font-semibold">{bill.invoiceNo}</p>
            <p className="text-sm">{t("bill.date")}: {day(bill.issuedOn)}</p>
            <p className="text-sm">{t("khata.bill.dueOn")}: {day(bill.dueOn)}</p>
          </div>
        </header>
        <p>
          <span className="block text-sm text-muted">{t("bill.to")}</span>
          <strong className="text-lg">{farmer.name}</strong>
          <span className="block">{(hindi && farmer.villageNameHi) || farmer.villageName}, {farmer.phone}</span>
        </p>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-ink text-left">
              <th className="py-2 pr-3">{t("bill.item")}</th><th className="py-2 pr-3 text-right">{t("bill.quantity")}</th>
              <th className="py-2 pr-3 text-right">{t("bill.rate")}</th><th className="py-2 text-right">{t("bill.amount")}</th>
            </tr>
          </thead>
          <tbody>
            {bill.lines.map((line) => (
              <tr key={line.id} className="break-inside-avoid border-b border-line align-top">
                <td className="py-2 pr-3">
                  {line.job ? (
                    <>
                      <strong>{(hindi && line.job.serviceNameHi) || line.job.serviceName}</strong>{line.job.fieldLabel && `, ${line.job.fieldLabel}`}
                      <span className="block text-muted">
                        {line.job.machineCode}, {day(line.job.doneAt)}.{" "}
                        {Number(line.rate) === 0 ? t("khata.bill.stuck") : `${t("khata.work", { acres: line.job.acres ?? 0, hours: line.job.meterHours })} (${line.job.meterStart} → ${line.job.meterEnd})`}
                      </span>
                    </>
                  ) : line.description}
                </td>
                <td className="whitespace-nowrap py-2 pr-3 text-right">{line.quantity} {t(`khata.unit.${line.unit}`)}</td>
                <td className="whitespace-nowrap py-2 pr-3 text-right">{rupees(line.rate)}</td>
                <td className="whitespace-nowrap py-2 text-right font-semibold">{rupees(line.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <dl className="ml-auto grid w-full max-w-xs gap-1">
          <Sum label={t("bill.total")} value={rupees(bill.total)} strong />
          {Number(bill.paid) > 0 && <Sum label={t("khata.paid")} value={rupees(bill.paid)} />}
          <Sum label={t("bill.left")} value={rupees(left)} strong />
          {due > 0 && Math.round(due * 100) !== Math.round(left * 100) && <Sum label={t("bill.allDue")} value={rupees(due)} />}
        </dl>
        <p className="text-sm">{t("khata.bill.noGst")}</p>
        {upi && due > 0 && <div className="break-inside-avoid border-t border-line pt-4"><PayByUpi account={upi} farmerId={farmer.id} amount={farmer.due} /></div>}
      </article>
    </main>
  );
}

const Sum = ({ label, value, strong }: { label: string; value: string; strong?: boolean }) => (
  <div className={`flex justify-between gap-4 ${strong ? "text-lg font-bold" : ""}`}><dt>{label}</dt><dd>{value}</dd></div>
);
