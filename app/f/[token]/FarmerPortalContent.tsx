"use client";
import { useState, useSyncExternalStore, type FormEvent } from "react";
import * as Tabs from "@radix-ui/react-tabs";
import { CalendarClock, FileText, Phone } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import { CalendarDate } from "@/components/CalendarDate";
import { CallOffice } from "@/components/CallOffice";
import { Badge, Empty, Notice, Section, Stats, type Tone, Paged } from "@/components/kit";
import { PayByUpi } from "@/components/PayByUpi";
import { JobPhotos } from "@/components/JobPhotos";
import { Progress } from "@/components/Progress";
import { When } from "@/components/When";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { timeText } from "@/shared/dates";
import { formatAcres, formatMoney } from "@/shared/format";
import { fromPaise, toPaise } from "@/shared/money";
import type { FarmerPortalData, PortalBooking, PortalBookingStatus, PortalInvoice } from "@/shared/schemas/portal";
import type { UpiAccount } from "@/shared/upi";
import { LiveJob, useLiveJobs } from "./LiveJob";
import { PayOnline } from "./PayOnline";
import { PickDay } from "./PickDay";

const TONE: Record<PortalBookingStatus, Tone> = { queued: "neutral", scheduled: "good", in_progress: "info", completed: "neutral", cancelled: "neutral" };
const BILL_TONE = { paid: "good", late: "bad", part: "warn", unpaid: "neutral" } as const satisfies Record<string, Tone>;
/** Still to come, or going on now. */
const open = (b: PortalBooking) => b.status === "scheduled" || b.status === "in_progress";
const tab = "data-[state=active]:border-brand-600! data-[state=active]:font-semibold! data-[state=active]:text-ink!";

function onHash(changed: () => void) {
  window.addEventListener("hashchange", changed);
  return () => window.removeEventListener("hashchange", changed);
}

function ChangeDateForm({
  token,
  booking,
  today,
  onDone,
  onCancel,
}: {
  token: string;
  booking: PortalBooking;
  today: string;
  onDone: (nextDate: string) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [date, setDate] = useState(booking.preferredDate < today ? today : booking.preferredDate);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (!date) {
      setError(t("rates.errors.day"));
      return;
    }
    setBusy(true);
    try {
      await call(`/api/f/${encodeURIComponent(token)}/bookings/${booking.id}`, {
        method: "PATCH",
        body: { preferredDate: date },
      });
      onDone(date);
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      setError(err.status === 0 ? t("errors.noConnection") : t(err.code === "USE_RESCHEDULE" ? "portal.dateFixedHint" : `api.${err.code}`, err.message));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="live-only mt-2 grid gap-3 rounded-xl border border-line bg-surface p-3" noValidate>
      <PickDay label={t("ask.day")} name="preferredDate" today={today} value={date} invalid={Boolean(error)} onChange={setDate} />
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={ui.primary} disabled={busy}>
          {busy ? t("auth.wait") : t("portal.saveDate")}
        </button>
        <button type="button" className={ui.secondary} disabled={busy} onClick={onCancel}>
          {t("farmers.cancel")}
        </button>
      </div>
    </form>
  );
}

const Fact = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="rounded-lg bg-canvas px-3 py-2">
    <dt className="text-xs text-muted">{label}</dt>
    <dd className="font-medium">{children}</dd>
  </div>
);

export function FarmerPortalContent({
  data,
  token,
  farmerId,
  today,
  toCheck,
  upi,
  online,
}: {
  data: FarmerPortalData;
  token: string;
  farmerId: number;
  today: string;
  /** Jobs that ask for their yes or no at the top of the page. */
  toCheck: number[];
  upi: UpiAccount | null;
  online: { test: boolean } | null;
}) {
  // The address remembers the tab, so Back on a bill returns to the bills.
  const hash = useSyncExternalStore(onHash, () => window.location.hash, () => "");
  const [picked, setPicked] = useState<string | null>(null);
  const view = picked ?? (hash === "#bills" ? "bills" : "jobs");
  function setView(next: string) {
    setPicked(next);
    window.history.replaceState(null, "", next === "bills" ? "#bills" : window.location.pathname);
  }
  const [editingId, setEditingId] = useState<number | null>(null);
  const [dateNotice, setDateNotice] = useState<{ id: number; date: string } | null>(null);
  const router = useRouter();
  useLiveJobs(token, data.bookings);
  const { t, i18n } = useTranslation();
  const hindi = i18n.language === "hi";
  const owes = Number(data.summary.balanceDue) > 0;
  const state = (bill: PortalInvoice) => toPaise(bill.paid) >= toPaise(bill.totalAmount) ? "paid" : bill.dueOn < today ? "late" : Number(bill.paid) > 0 ? "part" : "unpaid";
  const late = data.summary.oldestDueOn !== null && data.summary.oldestDueOn < today;

  // Finished work stays with the current bookings until a week after its bill.
  const isPast = (b: (typeof data.bookings)[number]) => !b.isRecent && (b.status === "completed" || b.status === "cancelled");
  const current = data.bookings.filter((b) => !isPast(b));
  const past = data.bookings.filter(isPast);
  const renderBookings = (items: typeof data.bookings) => (
    <Paged rows={items} size={3}>{(page) => (
      <ul className="divide-y divide-line text-base">
        {page.map((b) => {
          const unitLabel = t(`portal.units.${b.billingUnit}`, b.billingUnit);
          return (
            <li key={b.id} className="grid gap-1.5 py-4">
              <div className="flex items-start justify-between gap-3">
                <p className="text-[1.0625rem] font-semibold">{(hindi && b.serviceNameHi) || b.serviceName}</p>
                <Badge tone={TONE[b.status]}>{t(`portal.statuses.${b.status}`)}</Badge>
              </div>
              {b.startsAt ? (
                <p className={open(b) ? "text-xl font-semibold" : ""}>
                  {b.status === "scheduled" && <span className="block text-sm font-normal text-muted">{t("portal.time")}</span>}
                  <When at={b.startsAt} />
                  {b.endsAt && <span suppressHydrationWarning>{` – ${timeText(new Date(b.endsAt), i18n.language)}`}</span>}
                </p>
              ) : (
                <p>
                  {t("portal.preferredDate")}: <CalendarDate day={b.preferredDate} />
                  {b.queuePosition && (
                    <span className="flex flex-wrap items-center gap-x-3 font-medium">{t("portal.queuePos", { pos: b.queuePosition })}
                      <Link href={`/queue?filter=${encodeURIComponent(b.queueList)}&find=${b.bookingCode}`} className="live-only inline-flex min-h-11 items-center text-brand-700 underline">{t("portal.seeQueue")}</Link>
                    </span>
                  )}
                </p>
              )}
              {b.status === "cancelled" ? b.cancelReason && <p>{t("portal.cancelReason", { reason: b.cancelReason })}</p> : <Progress steps={b.steps} working={b.status === "in_progress"} />}
              {open(b) && <LiveJob job={b} />}
              {b.answer && !toCheck.includes(b.id) && <p className={`font-medium ${b.answer === "disputed" ? "text-gold-700" : ""}`}>{t(`portal.steps.notes.${b.answer}`)}</p>}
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
              <details>
              <summary className="min-h-11 py-2.5 font-medium text-brand-700">{t("portal.details")}</summary>
              <dl className="grid gap-2 text-sm sm:grid-cols-2">
                {b.crop && <Fact label={t("portal.crop")}>{t(`board.crop.${b.crop}`, b.crop)}</Fact>}
                {b.toolKind && <Fact label={t("portal.tool")}>{t(`board.tool.${b.toolKind}`, b.toolKind)}</Fact>}
                {b.estimatedQuantity && (
                  <Fact label={t("portal.quantity")}>
                    {b.estimatedQuantity} {unitLabel}
                  </Fact>
                )}
                <Fact label={t("portal.rate")}>
                  {formatMoney(b.quotedRate)}/{unitLabel}
                  {b.minimumCharge && (
                    <span className="block text-xs text-muted">
                      {t("portal.minimumCharge", { amount: formatMoney(b.minimumCharge) })}
                    </span>
                  )}
                </Fact>
                {b.machines.length > 0 && <Fact label={t("portal.machines")}>{b.machines.join(" + ")}</Fact>}
                {b.bookedByName && (
                  <Fact label={t("portal.bookedBy")}>
                    {b.bookedByName}
                    {b.bookedByPhone && (
                      <>
                        {" · "}
                        <a href={`tel:${b.bookedByPhone}`} className="underline">
                          {b.bookedByPhone}
                        </a>
                      </>
                    )}
                  </Fact>
                )}
              </dl>
              </details>
              {dateNotice?.id === b.id && (
                <p role="status" className="rounded-lg bg-brand-50 px-3 py-2 text-sm font-medium text-brand-800">
                  {t("portal.dateSaved")} <CalendarDate day={dateNotice.date} />
                </p>
              )}
              {b.canChangeDate &&
                (editingId === b.id ? (
                  <ChangeDateForm
                    token={token}
                    booking={b}
                    today={today}
                    onDone={(nextDate) => {
                      setEditingId(null);
                      setDateNotice({ id: b.id, date: nextDate });
                      router.refresh();
                    }}
                    onCancel={() => setEditingId(null)}
                  />
                ) : (
                  <div className="live-only pt-1">
                    <button
                      type="button"
                      className={ui.secondary}
                      onClick={() => {
                        setDateNotice(null);
                        setEditingId(b.id);
                      }}
                    >
                      <CalendarClock size={17} aria-hidden /> {t("portal.changeDate")}
                    </button>
                  </div>
                ))}
              {b.operatorName && (
                <p>{t("portal.operator")}: {b.operatorName}{open(b) && b.operatorPhone && `, ${b.operatorPhone}`}</p>
              )}
              {open(b) && b.operatorPhone && (
                <a href={`tel:${b.operatorPhone}`} className={`${ui.secondary} mt-1 min-h-[3.25rem]! text-[1.0625rem]! sm:justify-self-start`}><Phone size={19} aria-hidden /> {t("portal.callOperator")}</a>
              )}
              {b.status === "scheduled" && <p className="text-sm text-muted">{t("portal.dateFixedHint")}</p>}
            </li>
          );
        })}
      </ul>
    )}</Paged>
  );
  return (
    <div className="grid min-w-0 gap-6">
      {owes ? (
        <div className={`${ui.card} flex flex-wrap items-center justify-between gap-x-4 gap-y-3 p-4 sm:p-5`}>
          <div>
            <p className="text-muted">{t("farmers.balance")}</p>
            <p className="text-3xl font-semibold tracking-tight">{formatMoney(data.summary.balanceDue)}</p>
            {data.summary.oldestDueOn && <p className={late ? "font-medium text-danger" : "text-muted"}>{t(late ? "portal.lateSince" : "khata.bill.dueOn")} <CalendarDate day={data.summary.oldestDueOn} /></p>}
          </div>
          {view === "jobs" && <button type="button" onClick={() => setView("bills")} className={`${ui.primary} min-h-13! text-[1.0625rem]!`}>{t("portal.payNow")}</button>}
        </div>
      ) : data.invoices.length > 0 && (
        <Notice tone="good">{Number(data.summary.balanceDue) < 0 ? t("portal.advance", { amount: formatMoney(String(-Number(data.summary.balanceDue))) }) : t("listen.clear")}</Notice>
      )}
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
            <p className="py-5 text-muted">{t("portal.noBookings")}</p>
          ) : (
            <>
              {renderBookings(current)}
              {past.length > 0 && (
                <details open={!current.length && !data.asks.length} className={current.length > 0 ? "border-t border-line" : ""}>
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
          <Section title={t("portal.billsTitle")}>
            {data.invoices.length === 0 ? (
              <Empty>{t("portal.noBills")}</Empty>
            ) : (
              <Paged rows={data.invoices} size={3}>{(page) => (
                <ul className="divide-y divide-line border-y border-line text-base">
                  {page.map((inv) => (
                    <li key={inv.id} className="pt-3 pb-2">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-semibold">{inv.invoiceNo}</p>
                          <p className="text-sm text-muted">{t("portal.issued")}: <CalendarDate day={inv.issuedOn} /></p>
                          {state(inv) !== "paid" && <p className={`text-sm ${state(inv) === "late" ? "text-danger" : "text-muted"}`}>{t("khata.bill.dueOn")}: <CalendarDate day={inv.dueOn} /></p>}
                          {state(inv) !== "paid" && Number(inv.paid) > 0 && <p className="text-sm">{t("khata.bill.left", { paid: formatMoney(inv.paid), left: formatMoney(fromPaise(toPaise(inv.totalAmount) - toPaise(inv.paid))) })}</p>}
                        </div>
                        <div className="grid justify-items-end gap-1">
                          <p className="text-lg font-semibold">{formatMoney(inv.totalAmount)}</p>
                          <Badge tone={BILL_TONE[state(inv)]}>{t(`khata.bill.${state(inv)}`)}</Badge>
                        </div>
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
                      <Link href={`/f/${token}/bill/${inv.id}`} className={ui.ghost}>
                        <FileText aria-hidden className="size-4" /> {t("portal.openBill")}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}</Paged>
            )}
          </Section>

          {data.payments.length > 0 && (
            <Section title={t("portal.paymentsTitle")}>
              <Paged rows={data.payments} size={3}>{(page) => (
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
          <Stats
            items={[
              { label: t("farmers.billed"), value: formatMoney(data.summary.totalBilled) },
              { label: t("farmers.paid"), value: formatMoney(data.summary.totalPaid), tone: "good" },
            ]}
          />
        </Tabs.Content>
      </Tabs.Root>
      <div className="grid gap-3 border-t border-line pt-4 text-sm">
        <div>
          <p className="font-medium">{t("portal.phone")}: {data.farmer.phone}</p>
          <p className="text-muted">{t("portal.officeHelps")}</p>
        </div>
        <CallOffice />
      </div>
    </div>
  );
}
