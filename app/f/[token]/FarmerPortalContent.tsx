"use client";
import { useState } from "react";
import * as Tabs from "@radix-ui/react-tabs";
import { CalendarCheck, Wallet, Phone, ChevronRight, Printer } from "lucide-react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { CalendarDate } from "@/components/CalendarDate";
import { PayByUpi } from "@/components/PayByUpi";
import { When } from "@/components/When";
import { ui } from "@/lib/ui";
import { formatAcres, formatMoney } from "@/shared/format";
import type { FarmerPortalData } from "@/shared/schemas/portal";
import type { UpiAccount } from "@/shared/upi";

export function FarmerPortalContent({ data, token, farmerId, upi }: { data: FarmerPortalData; token: string; farmerId: number; upi: UpiAccount | null }) {
  const [tab, setTab] = useState("jobs");
  const { t, i18n } = useTranslation();

  const current = data.bookings.filter((b) => b.status !== "completed" && b.status !== "cancelled");
  const past = data.bookings.filter((b) => b.status === "completed" || b.status === "cancelled");
  const renderBookings = (items: typeof data.bookings) => (
    <ul className="space-y-3">
      {items.map((b) => (
        <li key={b.id} className={`${ui.card} space-y-2 p-4`}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-lg font-bold">{(i18n.language === "hi" && b.serviceNameHi) || b.serviceName}</p>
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
            <p className="rounded-lg bg-brand-50 p-3 text-lg font-semibold text-brand-800">
              {t("portal.time")}: <When at={b.startsAt} />
            </p>
          ) : (
            <p className="text-sm text-muted">
              {t("portal.preferredDate")}: <CalendarDate day={b.preferredDate}/>
              {b.queuePosition ? ` · ${t("portal.queuePos", { pos: b.queuePosition })}` : ""}
            </p>
          )}

          {b.waitingForRain && (
            <p className="rounded-xl bg-gold-50 p-2 text-sm font-medium text-gold-700">
              {t("portal.waitingForRain", { mm: b.rainMm ?? 0 })}
            </p>
          )}

          {b.status === "cancelled" && b.cancelReason && (
            <p className="rounded-xl bg-canvas p-2 text-sm text-muted">
              {t("portal.cancelReason", { reason: b.cancelReason })}
            </p>
          )}

          {b.photos && b.photos.length > 0 && (
            <div className="live-only flex flex-wrap gap-2">
              {b.photos.map((photo) => (
                <a key={photo.id} href={`/api/f/${encodeURIComponent(token)}/photos/${photo.id}`} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/api/f/${encodeURIComponent(token)}/photos/${photo.id}`}
                    alt={t("portal.fieldPhoto")}
                    className="size-20 rounded-xl border border-line object-cover"
                    loading="lazy"
                  />
                </a>
              ))}
            </div>
          )}

          {b.operatorName && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-canvas p-3 text-sm">
              <span className="font-medium">
                {t("portal.operator")}: {b.operatorName}
              </span>
              {b.operatorPhone && (
                <a
                  href={`tel:${b.operatorPhone}`}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-600 px-3 text-base font-semibold text-white"
                >
                  <Phone size={17} /> {b.operatorPhone}
                </a>
              )}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
  return (
    <Tabs.Root value={tab} onValueChange={setTab} className="space-y-4">
      <Tabs.List className="segments">
        <Tabs.Trigger value="jobs">
          <CalendarCheck size={19} />
          {t("portal.bookingsTitle")}
        </Tabs.Trigger>
        <Tabs.Trigger value="bills">
          <Wallet size={19} />
          {t("design.account")}
        </Tabs.Trigger>
      </Tabs.List>
      <Tabs.Content value="jobs" className="space-y-3">
        <button
          type="button"
          onClick={() => setTab("bills")}
          className="flex w-full min-h-14 items-center justify-between gap-2 rounded-2xl bg-brand-800 px-4 py-3 text-left text-white"
        >
          {t("farmers.balance")}
          <strong className="ml-auto text-xl">{formatMoney(data.summary.balanceDue)}</strong>
          <ChevronRight size={19} />
        </button>
        {data.bookings.length === 0 ? (
          <p className={`${ui.card} p-4 text-sm text-muted`}>{t("portal.noBookings")}</p>
        ) : (
          <>
            {renderBookings(current)}
            {past.length > 0 && (
              <details open={!current.length}>
                <summary className="min-h-12 py-3 font-semibold">
                  {t("design.history")} · {past.length}
                </summary>
                {renderBookings(past)}
              </details>
            )}
          </>
        )}
      </Tabs.Content>
      <Tabs.Content value="bills" className="space-y-6">
        <section className="space-y-3">
          <h2 className="text-xl font-bold">{t("portal.billsTitle")}</h2>
          <div className="portal-totals grid grid-cols-2 gap-2">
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
            <div className={`${ui.card} p-4`}>
              <PayByUpi account={upi} farmerId={farmerId} amount={data.summary.balanceDue} tap />
            </div>
          )}

          {data.invoices.length === 0 ? (
            <p className={`${ui.card} p-4 text-sm text-muted`}>{t("portal.noBills")}</p>
          ) : (
            <ul className="space-y-3">
              {data.invoices.map((inv, index) => (
                <li key={inv.id} className={`${ui.card} space-y-3 p-4`}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-bold">{inv.invoiceNo}</p>
                      <p className="text-xs text-muted">
                        {t("portal.issued")}: <CalendarDate day={inv.issuedOn}/> · {t("portal.due")}: <CalendarDate day={inv.dueOn}/>
                      </p>
                    </div>
                    <p className="text-lg font-bold">{formatMoney(inv.totalAmount)}</p>
                  </div>
                  <details>
                    <summary className="min-h-11 py-2 font-semibold text-brand-700">{t("design.details")}</summary>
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
                    <p className="text-xs text-muted">{t("khata.bill.noGst")}</p>
                  </details>
                  <Link href={`/f/${token}/bill/${inv.id}`} className={`${ui.secondary}${index >= 3 ? " live-only" : ""}`}>
                    <Printer aria-hidden className="size-4" /> {t("bill.print")}
                  </Link>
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
      </Tabs.Content>
    </Tabs.Root>
  );
}
