"use client";
import { useQuery } from "@tanstack/react-query";
import { Printer, UserRound } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Badge, Empty, Notice, PageHeader, Section, Segments, Sheet, Stats, type Tone, Paged } from "@/components/kit";
import { PayByUpi } from "@/components/PayByUpi";
import { When } from "@/components/When";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { fromPaise, rupees, toPaise } from "@/shared/money";
import { PAYMENT_METHODS, paymentSchema, voidSchema, type BillJob, type FarmerKhata, type Invoice, type KhataPayment, type PaymentMethod } from "@/shared/schemas/billing";
import type { UpiAccount } from "@/shared/upi";
import { Day, Problem, useErrorText, useKhataAction } from "../parts";
import { PayLater } from "./PayLater";

export function FarmerKhataScreen({ farmerId, today, upi }: { farmerId: number; today: string; upi: UpiAccount | null }) {
  const { t, i18n } = useTranslation();
  const errorText = useErrorText();
  const khata = useQuery({ queryKey: ["khata", farmerId], queryFn: () => call<FarmerKhata>(`/api/khata/${farmerId}`) });
  const data = khata.data;
  const due = Number(data?.farmer.due ?? 0);
  return (
    <div className="grid gap-8">
      <PageHeader
        back={{ href: "/office/khata", label: t("khata.back") }}
        title={data?.farmer.name ?? t("khata.title")}
        note={data && (
          <><a className="font-medium text-brand-700 hover:underline" href={`tel:${data.farmer.phone}`}>{data.farmer.phone}</a> · {(i18n.language === "hi" && data.farmer.villageNameHi) || data.farmer.villageName}</>
        )}
        actions={<Link href={`/office/farmers/${farmerId}`} className={ui.secondary}><UserRound aria-hidden size={17} /> {t("desk.openFarmer")}</Link>}
      />
      {khata.isPending && <p className="text-muted">{t("jobs.loading")}</p>}
      <Problem text={khata.isError ? errorText(khata.error) : undefined} />
      {data && (
        <>
          <Stats
            items={[
              { label: t("khata.billed"), value: rupees(data.farmer.billed) },
              { label: t("khata.paid"), value: rupees(data.farmer.paid) },
              due < 0 ? { label: t("khata.advanceLabel"), value: rupees(-due), tone: "good" }
                : { label: t("khata.due"), value: rupees(data.farmer.due), tone: data.farmer.overdueSince ? "bad" : "neutral", note: data.farmer.overdueSince && <>{t("khata.overdue")} <Day day={data.farmer.overdueSince} /></> },
            ]}
          />
          {/* On a phone: jobs to bill, then the payment form, then the past. The second row takes the height left beside the form. */}
          <div className="grid items-start gap-x-10 gap-y-8 xl:grid-cols-[minmax(0,1fr)_22rem] xl:grid-rows-[auto_1fr]">
            {data.jobs.length > 0 && <JobsToBill farmerId={farmerId} jobs={data.jobs} />}
            <PaymentForm farmerId={farmerId} due={data.farmer.due} upi={upi}><PayLater farmerId={farmerId} today={today} due={data.farmer.due} promisedOn={data.farmer.promisedOn} /></PaymentForm>
            <div className="grid gap-8 xl:col-start-1">
              <Bills invoices={data.invoices} today={today} />
              <Payments payments={data.payments} />
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Payments({ payments }: { payments: FarmerKhata["payments"] }) {
  const { t } = useTranslation();
  const [wrong, setWrong] = useState<KhataPayment | null>(null);
  return (
    <Section title={t("khata.payments")}>
      {payments.length === 0 ? <Empty>{t("khata.noPayments")}</Empty> : (
        <Paged rows={payments}>{(page) => (
          <table className="data">
            <thead>
              <tr>
                <th>{t("khata.payment.when")}</th>
                <th>{t("khata.payment.how")}</th>
                <th>{t("khata.payment.taken")}</th>
                <th className="num">{t("khata.payment.amount")}</th>
              </tr>
            </thead>
            <tbody>
              {page.map((payment) => (
                <tr key={payment.id}>
                  <td className="whitespace-nowrap"><When at={payment.receivedAt} /></td>
                  <td>{t(`khata.method.${payment.method}`)}{payment.reference && <span className="text-sm text-muted md:block"> {payment.reference}</span>}</td>
                  <td data-label={t("khata.payment.taken")}>
                    {payment.receivedBy}
                    {payment.cancelReason && <span className="block text-sm text-danger">{t("khata.bill.voidReason", { reason: payment.cancelReason })}</span>}
                  </td>
                  <td className="num end">
                    <span className={`whitespace-nowrap font-semibold ${payment.cancelReason ? "text-muted line-through" : ""}`}>{rupees(payment.amount)}</span>
                    {!payment.cancelReason && <button type="button" className={`${ui.quiet} mt-1 ml-auto flex! py-1 whitespace-normal! text-danger`} onClick={() => setWrong(payment)}>{t("khata.pay.wrong")}</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}</Paged>
      )}
      <Sheet title={t("khata.pay.wrong")} note={wrong && rupees(wrong.amount)} open={wrong !== null} onClose={() => setWrong(null)}>
        {wrong && <CancelPayment payment={wrong} close={() => setWrong(null)} />}
      </Sheet>
    </Section>
  );
}

function JobsToBill({ farmerId, jobs }: { farmerId: number; jobs: BillJob[] }) {
  const { t, i18n } = useTranslation();
  const { busy, problem, run } = useKhataAction();
  const [left, setLeft] = useState<number[]>([]);
  const hindi = i18n.language === "hi";
  const keyOf = (job: BillJob) => job.parts[0]!.bookingId;
  const chosen = jobs.filter((job) => job.ready && !left.includes(keyOf(job)));
  const total = fromPaise(chosen.reduce((sum, job) => sum + toPaise(job.total), BigInt(0)));
  const make = () =>
    run(() => call("/api/invoices", { body: { farmerId, jobCardIds: chosen.flatMap((job) => job.parts.filter((part) => part.invoiceId === null).map((part) => part.jobCardId)) } }));
  return (
    <Section title={t("khata.jobs.title")} className="xl:col-start-1">
      <Paged rows={jobs} size={6}>{(page) => (
        <ul className="divide-y divide-line border-y border-line">
          {page.map((job) => (
            <li key={keyOf(job)} className="py-4">
              <label className="flex items-start gap-3">
                <input name="left"
                  type="checkbox" className="mt-1 size-5 shrink-0 accent-brand-600" disabled={!job.ready} checked={job.ready && !left.includes(keyOf(job))}
                  onChange={(event) => setLeft((old) => (event.target.checked ? old.filter((id) => id !== keyOf(job)) : [...old, keyOf(job)]))}
                />
                <span className="grid flex-1 gap-2">
                  {job.parts.map((part) => (
                    <span key={part.bookingId} className="flex justify-between gap-x-4">
                      <span>
                        <span className="font-medium">{(hindi && part.serviceNameHi) || part.serviceName}</span>
                        {part.fieldLabel && `, ${part.fieldLabel}`}{part.machineCode && `, ${part.machineCode}`}{part.doneAt && <>, <Day day={part.doneAt} /></>}
                        {part.state === "agreed" ? (
                          <span className="block text-sm text-muted">
                            {t("khata.work", { acres: part.acres ?? 0, hours: part.meterHours })}
                            {part.stuckMinutes ? ` · ${t("khata.stuck", { n: part.stuckMinutes })}` : ""}
                            {` · ${part.quantity} ${t(`khata.unit.${part.unit}`)} × ${rupees(part.rate)}`}
                          </span>
                        ) : (
                          <span className="block text-sm font-medium text-gold-700">{t(`khata.state.${part.state}`)}</span>
                        )}
                        {part.agreedByOffice && <span className="block text-sm text-gold-700">{t("review.officeSaidYes")}</span>}
                        {part.doneAt && <Link href={`/office/review/${part.bookingId}`} className="text-sm font-medium text-brand-700 hover:underline">{t("review.open")}</Link>}
                      </span>
                      {part.amount && <strong className="shrink-0 font-semibold">{rupees(part.amount)}</strong>}
                    </span>
                  ))}
                  {!job.ready && <span className="text-sm font-medium text-gold-700">{t("khata.jobs.wait")}</span>}
                  {job.acresWarning && <span className="text-sm font-medium text-gold-700">{t("khata.jobs.acres", job.acresWarning)}</span>}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}</Paged>
      {problem && <div className="mt-4"><Problem text={problem} /></div>}
      {jobs.some((job) => job.ready) && (
        <button type="button" className={`${ui.primary} mt-4`} disabled={busy || chosen.length === 0} onClick={() => void make()}>
          {busy ? t("auth.wait") : t("khata.jobs.make", { amount: rupees(total) })}
        </button>
      )}
    </Section>
  );
}

function PaymentForm({ farmerId, due, upi, children }: { farmerId: number; due: string; upi: UpiAccount | null; children: ReactNode }) {
  const { t } = useTranslation();
  const { busy, problem, run, setFields, errorOf } = useKhataAction();
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [saved, setSaved] = useState("");
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  async function send(event: FormEvent) {
    event.preventDefault();
    setSaved("");
    const checked = paymentSchema.safeParse({ farmerId, method, amount, key, ...(method === "cash" ? {} : { reference }) });
    if (!checked.success) return setFields(Object.fromEntries(checked.error.issues.map((issue) => [String(issue.path[0]), issue.message])));
    // An extra zero is the usual slip. An advance is allowed, so this only asks.
    const over = Number(checked.data.amount) - Math.max(Number(due), 0);
    if (over > 0 && !window.confirm(t("khata.pay.more", { amount: rupees(checked.data.amount), extra: rupees(over) }))) return;
    if (!(await run(() => call("/api/payments", { body: checked.data })))) return;
    setSaved(t("khata.pay.saved", { amount: rupees(checked.data.amount) }));
    setAmount("");
    setReference("");
    setKey(crypto.randomUUID());
  }
  const valid = /^\d{1,8}(\.\d{1,2})?$/.test(amount.trim()) && Number(amount) > 0;
  return (
    <Section title={t("khata.pay.title")} note={t("khata.pay.help")} className="max-w-xl xl:col-start-2 xl:row-span-2 xl:row-start-1">
      <form className="grid gap-4" noValidate onSubmit={(event) => void send(event)}>
        <Segments label={t("khata.pay.how")} value={method} items={PAYMENT_METHODS.map((option) => ({ value: option, label: t(`khata.method.${option}`) }))} onSelect={setMethod} />
        <Field label={t("khata.pay.amount")} name="amount" value={amount} onChange={setAmount} error={errorOf("amount")} inputMode="decimal"
          hint={Number(due) > 0 ? t("khata.pay.owes", { amount: rupees(due) }) : undefined} />
        {method !== "cash" && <Field label={t(method === "upi" ? "khata.pay.upi" : "khata.pay.bank")} name="reference" value={reference} onChange={setReference} error={errorOf("reference")} />}
        {method === "upi" && upi && <PayByUpi account={upi} farmerId={farmerId} amount={valid ? amount.trim() : due} staff />}
        <Problem text={problem} />
        {saved && <Notice tone="good" role="status">{saved}</Notice>}
        <button type="submit" className={`${ui.primary} justify-self-start`} disabled={busy}>{busy ? t("auth.wait") : valid ? t("khata.pay.saveAmount", { amount: rupees(amount.trim()) }) : t("khata.pay.save")}</button>
      </form>
      {children}
    </Section>
  );
}

function Field({ label, hint, error, name, value, onChange, inputMode }: {
  label: string; hint?: string; error?: string; name: string; value: string; onChange: (value: string) => void; inputMode?: "decimal";
}) {
  return (
    <label className="grid content-start gap-1.5 text-sm font-medium">
      {label}
      <input name={name} value={value} onChange={(event) => onChange(event.target.value)} inputMode={inputMode} autoComplete="off" maxLength={60} className={ui.input} aria-invalid={Boolean(error)} />
      {hint && <span className="font-normal text-muted">{hint}</span>}
      {error && <span className="font-normal text-danger">{error}</span>}
    </label>
  );
}

const BILL_TONE: Record<string, Tone> = { void: "neutral", paid: "good", late: "bad", part: "warn", unpaid: "neutral" };
const billState = (bill: Invoice, today: string) =>
  bill.voidReason !== null ? "void" : Number(bill.total) <= Number(bill.paid) ? "paid" : bill.dueOn < today ? "late" : Number(bill.paid) > 0 ? "part" : "unpaid";

function Bills({ invoices, today }: { invoices: Invoice[]; today: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<number | null>(null);
  const shown = invoices.find((bill) => bill.id === open);
  return (
    <Section title={t("khata.bills")}>
      {invoices.length === 0 ? <Empty>{t("khata.noBills")}</Empty> : (
        <Paged rows={invoices}>{(page) => (
          <table className="data">
            <thead>
              <tr>
                <th>{t("khata.bill.no")}</th>
                <th>{t("khata.payment.when")}</th>
                <th>{t("khata.bill.dueOn")}</th>
                <th>{t("khata.status")}</th>
                <th className="num">{t("khata.payment.amount")}</th>
              </tr>
            </thead>
            <tbody>
              {page.map((bill) => {
                const state = billState(bill, today);
                return (
                  <tr key={bill.id} className="linked">
                    <td>
                      <button type="button" aria-haspopup="dialog" className="whole text-left font-medium" onClick={() => setOpen(bill.id)}>{bill.invoiceNo}</button>
                      <span className="block text-sm text-muted md:hidden"><Day day={bill.issuedOn} /></span>
                    </td>
                    <td className="wide-only whitespace-nowrap"><Day day={bill.issuedOn} /></td>
                    <td className="whitespace-nowrap" data-label={t("khata.bill.dueOn")}><Day day={bill.dueOn} /></td>
                    <td><Badge tone={BILL_TONE[state] ?? "neutral"}>{t(`khata.bill.${state === "void" ? "cancelled" : state}`)}</Badge></td>
                    <td className={`num end whitespace-nowrap font-semibold ${state === "void" ? "text-muted line-through" : ""}`}>{rupees(bill.total)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}</Paged>
      )}
      {shown && (
        <Sheet open title={shown.invoiceNo} note={<Day day={shown.issuedOn} />} onClose={() => setOpen(null)}>
          <Bill bill={shown} today={today} />
        </Sheet>
      )}
    </Section>
  );
}

function Bill({ bill, today }: { bill: Invoice; today: string }) {
  const { t, i18n } = useTranslation();
  const hindi = i18n.language === "hi";
  const state = billState(bill, today);
  const left = Number(bill.total) - Number(bill.paid);
  return (
    <div className="grid gap-5">
      <ul className="divide-y divide-line border-b border-line">
        {bill.lines.map((line) => (
          <li key={line.id} className="flex justify-between gap-x-4 pb-3 not-first:pt-3">
            <span>
              {line.job ? (
                <>
                  <span className="font-medium">{(hindi && line.job.serviceNameHi) || line.job.serviceName}</span>
                  {line.job.fieldLabel && `, ${line.job.fieldLabel}`}
                  <span className="block text-sm text-muted">{line.job.machineCode}, <Day day={line.job.doneAt} /></span>
                  <span className="block text-sm text-muted">
                    {Number(line.rate) === 0
                      ? t("khata.bill.stuck")
                      : `${t("khata.work", { acres: line.job.acres ?? 0, hours: line.job.meterHours })} (${line.job.meterStart} → ${line.job.meterEnd})`}
                  </span>
                </>
              ) : (
                <span className="font-medium">{line.description}</span>
              )}
              <span className="block text-sm">{line.quantity} {t(`khata.unit.${line.unit}`)} × {rupees(line.rate)}</span>
            </span>
            <span className="shrink-0 font-medium">{rupees(line.amount)}</span>
          </li>
        ))}
      </ul>
      <div className="grid gap-2">
        <p className="flex items-center justify-between gap-4 text-lg font-semibold">
          <span className="flex items-center gap-2">{t("bill.total")} <Badge tone={BILL_TONE[state] ?? "neutral"}>{t(`khata.bill.${state === "void" ? "cancelled" : state}`)}</Badge></span>
          <span className={state === "void" ? "text-muted line-through" : ""}>{rupees(bill.total)}</span>
        </p>
        {state === "void" ? (
          <p>{t("khata.bill.voidReason", { reason: bill.voidReason })}</p>
        ) : (
          <p>
            {t("khata.bill.dueOn")} <Day day={bill.dueOn} />. {left > 0 ? t("khata.bill.left", { paid: rupees(bill.paid), left: rupees(left) }) : t("khata.bill.settled")}
          </p>
        )}
        <p className="text-sm text-muted">{t("khata.bill.noGst")}</p>
      </div>
      {state !== "void" && (
        <div className="grid gap-5">
          <Link href={`/bill/${bill.id}`} className={`${ui.primary} justify-self-start`}><Printer aria-hidden size={17} /> {t("bill.print")}</Link>
          <VoidBill id={bill.id} no={bill.invoiceNo} />
        </div>
      )}
    </div>
  );
}

function CancelPayment({ payment, close }: { payment: KhataPayment; close: () => void }) {
  const { t } = useTranslation();
  const { busy, problem, run, setFields, errorOf } = useKhataAction();
  const [reason, setReason] = useState("");
  async function cancel(event: FormEvent) {
    event.preventDefault();
    const checked = voidSchema.safeParse({ reason });
    if (!checked.success) return setFields({ reason: checked.error.issues[0]!.message });
    if (await run(() => call(`/api/payments/${payment.id}/cancel`, { body: checked.data }))) close();
  }
  return (
    <form className="grid gap-4" noValidate onSubmit={(event) => void cancel(event)}>
      <p>{t("khata.pay.wrongHelp")}</p>
      <Field label={t("khata.bill.why")} name="reason" value={reason} onChange={setReason} error={errorOf("reason")} />
      <Problem text={problem} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={ui.danger} disabled={busy}>{busy ? t("auth.wait") : t("khata.pay.wrongSave", { amount: rupees(payment.amount) })}</button>
        <button type="button" className={ui.secondary} disabled={busy} onClick={close}>{t("jobs.farmer.cancel")}</button>
      </div>
    </form>
  );
}

function VoidBill({ id, no }: { id: number; no: string }) {
  const { t } = useTranslation();
  const { busy, problem, run, setFields, errorOf } = useKhataAction();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  if (!open) return <button type="button" className={`${ui.danger} justify-self-start`} onClick={() => setOpen(true)}>{t("khata.bill.void")}</button>;
  return (
    <form
      className="grid gap-4 border-t border-line pt-5" noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const checked = voidSchema.safeParse({ reason });
        if (!checked.success) return setFields({ reason: checked.error.issues[0]!.message });
        void run(() => call(`/api/invoices/${id}/void`, { body: checked.data }));
      }}
    >
      <p>{t("khata.bill.voidHelp")}</p>
      <Field label={t("khata.bill.why")} name="reason" value={reason} onChange={setReason} error={errorOf("reason")} />
      <Problem text={problem} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={ui.danger} disabled={busy}>{busy ? t("auth.wait") : t("khata.bill.voidSave", { no })}</button>
        <button type="button" className={ui.secondary} disabled={busy} onClick={() => setOpen(false)}>{t("jobs.farmer.cancel")}</button>
      </div>
    </form>
  );
}
