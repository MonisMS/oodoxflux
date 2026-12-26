"use client";
import { Printer } from "lucide-react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { PayByUpi } from "@/components/PayByUpi";
import { When } from "@/components/When";
import { ui } from "@/lib/ui";
import { formatAcres, formatMoney } from "@/shared/format";
import type { FarmerPortalData } from "@/shared/schemas/portal";
import type { UpiAccount } from "@/shared/upi";

export function FarmerPortalContent({ data, token, farmerId, upi }: { data: FarmerPortalData; token: string; farmerId: number; upi: UpiAccount | null }) {
  const { t, i18n } = useTranslation();

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h2 className="text-xl font-bold">{t("portal.bookingsTitle")}</h2>
        {data.bookings.length === 0 ? (
          <p className={`${ui.card} p-4 text-sm text-muted`}>{t("portal.noBookings")}</p>
        ) : (
          <ul className="space-y-3">
            {data.bookings.map((b) => (
              <li key={b.id} className={`${ui.card} space-y-2 p-4`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-lg font-bold">
                      {(i18n.language === "hi" && b.serviceNameHi) || b.serviceName}
                    </p>
                    <p className="text-sm text-muted">
                      {b.bookingCode}
                      {b.fieldLabel ? ` · ${b.fieldLabel}` : ""}
                      {b.areaAcres ? ` (${formatAcres(b.areaAcres)} ${t("farmers.units.acre")})` : ""}
                      {" · "}
                      {(i18n.language === "hi" && b.villageNameHi) || b.villageName}
                    </p>
                  </div>
                  <span className="rounded-full bg-brand-100 px-3 py-1 text-xs font-semibold text-brand-800">
                    {t(`portal.statuses.${b.status}`)}
                  </span>
                </div>

                {b.startsAt ? (
                  <p className="text-sm font-medium text-brand-800">
                    {t("portal.time")}: <When at={b.startsAt} />
                  </p>
                ) : (
                  <p className="text-sm text-muted">
                    {t("portal.preferredDate")}: {b.preferredDate}
                    {b.queuePosition ? ` · ${t("portal.queuePos", { pos: b.queuePosition })}` : ""}
                  </p>
                )}

                {b.waitingForRain && (
                  <p className="rounded-xl bg-gold-50 p-2 text-sm font-medium text-gold-700">
                    {t("portal.waitingForRain", { mm: b.rainMm ?? 0 })}
                  </p>
                )}

                {b.operatorName && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-canvas p-3 text-sm">
                    <span className="font-medium">
                      {t("portal.operator")}: {b.operatorName}
                    </span>
                    {b.operatorPhone && (
                      <a
                        href={`tel:${b.operatorPhone}`}
                        className="font-semibold text-brand-700 underline"
                      >
                        {b.operatorPhone}
                      </a>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-bold">{t("portal.billsTitle")}</h2>
        <div className="grid grid-cols-3 gap-2">
          <div className={`${ui.card} p-3 text-center`}>
            <p className="text-xs text-muted">{t("farmers.billed")}</p>
            <p className="mt-1 text-base font-bold">{formatMoney(data.summary.totalBilled)}</p>
          </div>
          <div className={`${ui.card} p-3 text-center`}>
            <p className="text-xs text-muted">{t("farmers.paid")}</p>
            <p className="mt-1 text-base font-bold text-brand-700">{formatMoney(data.summary.totalPaid)}</p>
          </div>
          <div className={`${ui.card} p-3 text-center`}>
            <p className="text-xs text-muted">{t("farmers.balance")}</p>
            <p className={`mt-1 text-base font-bold ${Number(data.summary.balanceDue) > 0 ? "text-danger" : ""}`}>
              {formatMoney(data.summary.balanceDue)}
            </p>
          </div>
        </div>

        {upi && Number(data.summary.balanceDue) > 0 && (
          <div className={`${ui.card} p-4`}><PayByUpi account={upi} farmerId={farmerId} amount={data.summary.balanceDue} tap /></div>
        )}

        {data.invoices.length === 0 ? (
          <p className={`${ui.card} p-4 text-sm text-muted`}>{t("portal.noBills")}</p>
        ) : (
          <ul className="space-y-3">
            {data.invoices.map((inv) => (
              <li key={inv.id} className={`${ui.card} space-y-3 p-4`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-bold">{inv.invoiceNo}</p>
                    <p className="text-xs text-muted">
                      {t("portal.issued")}: {inv.issuedOn} · {t("portal.due")}: {inv.dueOn}
                    </p>
                  </div>
                  <p className="text-lg font-bold">{formatMoney(inv.totalAmount)}</p>
                </div>
                <ul className="divide-y divide-line text-sm">
                  {inv.lines.map((line) => (
                    <li key={line.id} className="flex items-start justify-between gap-3 py-2">
                      <div>
                        <p>{line.description}</p>
                        <p className="text-xs text-muted">
                          {line.quantity} {t(`portal.units.${line.unit}`, line.unit)} × {formatMoney(line.rate)}
                        </p>
                      </div>
                      <span className="font-medium">{formatMoney(line.amount)}</span>
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-muted">{inv.taxNote}</p>
                <Link href={`/f/${token}/bill/${inv.id}`} className={ui.secondary}><Printer aria-hidden className="size-4" /> {t("bill.print")}</Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {data.payments.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-xl font-bold">{t("portal.paymentsTitle")}</h2>
          <ul className={`${ui.card} divide-y divide-line`}>
            {data.payments.map((p) => (
              <li key={p.id} className="flex items-center justify-between p-3 text-sm">
                <div>
                  <p className="font-medium">
                    {t(`portal.paymentMethods.${p.method}`, p.method.replaceAll("_", " "))}
                  </p>
                  <p className="text-xs text-muted">
                    <When at={p.receivedAt} />
                  </p>
                </div>
                <span className="font-bold text-brand-700">{formatMoney(p.amount)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
