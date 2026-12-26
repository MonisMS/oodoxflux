"use client";
import { useState } from "react";
import * as Tabs from "@radix-ui/react-tabs";
import { CalendarCheck, Phone, Printer } from "lucide-react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { CalendarDate } from "@/components/CalendarDate";
import { Badge, Empty, Section, Stats, type Tone, Paged } from "@/components/kit";
import { PayByUpi } from "@/components/PayByUpi";
import { JobPhotos } from "@/components/JobPhotos";
import { Progress } from "@/components/Progress";
import { When } from "@/components/When";
import { ui } from "@/lib/ui";
import { formatAcres, formatMoney } from "@/shared/format";
import type { FarmerPortalData, PortalBookingStatus } from "@/shared/schemas/portal";
import type { UpiAccount } from "@/shared/upi";
import { PayOnline } from "./PayOnline";

const TONE: Record<PortalBookingStatus, Tone> = { queued: "neutral", scheduled: "good", in_progress: "info", completed: "neutral", cancelled: "neutral" };
const tab = "data-[state=active]:border-brand-600! data-[state=active]:font-semibold! data-[state=active]:text-ink!";

export function FarmerPortalContent({ data, token, farmerId, upi, online }: { data: FarmerPortalData; token: string; farmerId: number; upi: UpiAccount | null; online: { test: boolean } | null }) {
  const [view, setView] = useState("jobs");
  const { t, i18n } = useTranslation();
  const hindi = i18n.language === "hi";
  const owes = Number(data.summary.balanceDue) > 0;

  // Finished work stays with the current bookings until a week after its bill.
  const isPast = (b: (typeof data.bookings)[number]) => !b.isRecent && (b.status === "completed" || b.status === "cancelled");
  const current = data.bookings.filter((b) => !isPast(b));
  const past = data.bookings.filter(isPast);
  const renderBookings = (items: typeof data.bookings) => (
    <Paged rows={items} size={6}>{(page) => (
      <ul className="divide-y divide-line text-base">
        {page.map((b) => (
          <li key={b.id} className="grid gap-1 py-4">
            <div className="flex items-start justify-between gap-3">
              <p className="text-[1.0625rem] font-semibold">{(hindi && b.serviceNameHi) || b.serviceName}</p>
              <Badge tone={TONE[b.status]}>{t(`portal.statuses.${b.status}`)}</Badge>
            </div>
            {b.startsAt ? (
              <p className={b.status === "scheduled" || b.status === "in_progress" ? "text-xl font-semibold" : ""}>
                <span className="block text-sm font-normal text-muted">{t("portal.time")}</span>
                <When at={b.startsAt} />
              </p>
            ) : (
              <p>
                {t("portal.preferredDate")}: <CalendarDate day={b.preferredDate} />
                {b.queuePosition && <span className="block font-medium">{t("portal.queuePos", { pos: b.queuePosition })}</span>}
              </p>
            )}
            {b.status === "cancelled" ? b.cancelReason && <p>{t("portal.cancelReason", { reason: b.cancelReason })}</p> : <Progress steps={b.steps} />}
            {b.answer && <p className={`font-medium ${b.answer === "disputed" ? "text-gold-700" : ""}`}>{t(`portal.steps.notes.${b.answer}`)}</p>}
            {b.status === "queued" && !b.waitingForRain && <p>{t("portal.steps.notes.received")}</p>}
            {b.isRest && <p>{t("portal.steps.isRest")}</p>}
            {b.hasRest && <p>{t("portal.steps.hasRest")}</p>}
            {b.waitingForRain && <p className="font-medium text-gold-700">{t("portal.waitingForRain", { mm: b.rainMm ?? 0 })}</p>}
            <p className="text-sm text-muted">
              {b.fieldLabel ? `${b.fieldLabel} ` : ""}
              {b.areaAcres ? `(${formatAcres(b.areaAcres)} ${t("farmers.units.acre")}) ` : ""}
              {(hindi && b.villageNameHi) || b.villageName} · {b.bookingCode}
            </p>
            {/* The ones still to be checked show their photos above, beside the yes and no. */}
            {b.photoIds.length > 0 && b.answer !== "waiting" && b.answer !== "disputed" && (
              <details className="live-only">
                <summary className="min-h-11 py-2.5 font-medium text-brand-700">{t("portal.fieldPhoto")}</summary>
                <JobPhotos photos={b.photoIds.map((id) => ({ id, url: `/api/f/${encodeURIComponent(token)}/jobs/${b.id}/photos/${id}` }))} />
              </details>
            )}
            {b.operatorName && (
              <div className="mt-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <span>{t("portal.operator")}: {b.operatorName}</span>
                {b.operatorPhone && (
                  <a href={`tel:${b.operatorPhone}`} className={ui.secondary}>
                    <Phone size={17} aria-hidden /> {b.operatorPhone}
                  </a>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    )}</Paged>
  );
  return (
    <div className="grid min-w-0 gap-6">
      <div className="lg:flex lg:items-center lg:justify-between lg:gap-6 lg:rounded-xl lg:border lg:border-line lg:bg-surface lg:p-6">
        <div>
          <p className="text-muted">{t("farmers.balance")}</p>
          <p className="text-4xl font-semibold tracking-tight">{formatMoney(data.summary.balanceDue)}</p>
        </div>
        {view === "jobs" && (
          <button type="button" onClick={() => setView("bills")} className={`${owes ? ui.primary : ui.secondary} mt-4 min-h-13! w-full text-[1.0625rem]! sm:w-auto lg:mt-0`}>
            {t(owes ? "portal.payNow" : "portal.billsTitle")}
          </button>
        )}
      </div>
      <Tabs.Root value={view} onValueChange={setView}>
        <Tabs.List className="tabs">
          <Tabs.Trigger value="jobs" className={tab}>{t("portal.bookingsTitle")}</Tabs.Trigger>
          <Tabs.Trigger value="bills" className={tab}>{t("design.account")}</Tabs.Trigger>
        </Tabs.List>
        <Tabs.Content value="jobs">
          {data.asks.length > 0 && (
            <Paged rows={data.asks} size={6}>{(page) => (
              <ul className="divide-y divide-line text-base">
                {page.map((ask) => (
                  <li key={ask.id} className="grid gap-1 py-4">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-[1.0625rem] font-semibold">{(hindi && ask.serviceNameHi) || ask.serviceName || t("progress.request")}{ask.part && <span className="block text-sm font-normal text-muted">{t("ask.part", ask.part)}</span>}</p>
                      <Badge tone={ask.status === "declined" ? "bad" : "warn"}>{t(`progress.${ask.status}`)}</Badge>
                    </div>
                    <p>{t("progress.askedOn")} <CalendarDate day={ask.askedOn} />{ask.preferredDate && <>, {t("progress.for")} <CalendarDate day={ask.preferredDate} /></>}</p>
                    <Progress steps={1} stopped={ask.status === "declined"} />
                    <p className="text-sm text-muted">{t(`progress.${ask.status}Help`)}</p>
                  </li>
                ))}
              </ul>
            )}</Paged>
          )}
          {data.asks.length > 0 && data.bookings.length === 0 ? null : data.bookings.length === 0 ? (
            <div className="pt-4"><Empty icon={CalendarCheck}>{t("portal.noBookings")}</Empty></div>
          ) : (
            <>
              {renderBookings(current)}
              {past.length > 0 && (
                <details open={!current.length} className={current.length > 0 ? "border-t border-line" : ""}>
                  <summary className="min-h-12 py-3 font-semibold">{t("design.history")} ({past.length})</summary>
                  {renderBookings(past)}
                </details>
              )}
            </>
          )}
        </Tabs.Content>
        <Tabs.Content value="bills" className="grid gap-8 pt-6">
          {online && <PayOnline token={token} amount={data.summary.balanceDue} test={online.test} />}
          {upi && owes && <PayByUpi account={upi} farmerId={farmerId} amount={data.summary.balanceDue} tap />}
          <Stats
            items={[
              { label: t("farmers.billed"), value: formatMoney(data.summary.totalBilled) },
              { label: t("farmers.paid"), value: formatMoney(data.summary.totalPaid), tone: "good" },
            ]}
          />
          <Section title={t("portal.billsTitle")}>
            {data.invoices.length === 0 ? (
              <Empty>{t("portal.noBills")}</Empty>
            ) : (
              <Paged rows={data.invoices} size={6}>{(page) => (
                <ul className="divide-y divide-line border-y border-line text-base">
                  {page.map((inv) => (
                    <li key={inv.id} className="pt-3 pb-2">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-semibold">{inv.invoiceNo}</p>
                          <p className="text-sm text-muted">{t("portal.issued")}: <CalendarDate day={inv.issuedOn} /></p>
                          <p className="text-sm text-muted">{t("portal.due")}: <CalendarDate day={inv.dueOn} /></p>
                        </div>
                        <p className="text-lg font-semibold">{formatMoney(inv.totalAmount)}</p>
                      </div>
                      <details>
                        <summary className="min-h-11 py-2.5 font-medium text-brand-700">{t("design.details")}</summary>
                        <ul className="divide-y divide-line">
                          {inv.lines.map((line) => (
                            <li key={line.id} className="flex items-start justify-between gap-3 py-2">
                              <div>
                                <p>{line.description}</p>
                                <p className="text-sm text-muted">
                                  {line.quantity} {t(`portal.units.${line.unit}`, line.unit)} × {formatMoney(line.rate)}
                                </p>
                              </div>
                              <span className="font-medium">{formatMoney(line.amount)}</span>
                            </li>
                          ))}
                        </ul>
                        <p className="pb-2 text-sm text-muted">{t("khata.bill.noGst")}</p>
                      </details>
                      <Link href={`/f/${token}/bill/${inv.id}`} className={`${ui.ghost}`}>
                        <Printer aria-hidden className="size-4" /> {t("bill.print")}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}</Paged>
            )}
          </Section>

          {data.payments.length > 0 && (
            <Section title={t("portal.paymentsTitle")}>
              <Paged rows={data.payments} size={6}>{(page) => (
                <ul className="divide-y divide-line border-y border-line text-base">
                  {page.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-3 py-3">
                      <div>
                        <p>{t(`portal.paymentMethods.${p.method}`, p.method.replaceAll("_", " "))}</p>
                        <p className="text-sm text-muted"><When at={p.receivedAt} /></p>
                      </div>
                      <span className="font-semibold">{formatMoney(p.amount)}</span>
                    </li>
                  ))}
                </ul>
              )}</Paged>
            </Section>
          )}
        </Tabs.Content>
      </Tabs.Root>
    </div>
  );
}
