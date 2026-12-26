"use client";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Printer } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { PayByUpi } from "@/components/PayByUpi";
import { When } from "@/components/When";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { rupees } from "@/shared/money";
import { PAYMENT_METHODS, paymentSchema, voidSchema, type BillJob, type FarmerKhata, type Invoice, type KhataPayment, type PaymentMethod } from "@/shared/schemas/billing";
import type { UpiAccount } from "@/shared/upi";
import { Day, Problem, useErrorText, useKhataAction } from "../parts";

export function FarmerKhataScreen({ farmerId, today, upi }: { farmerId: number; today: string; upi: UpiAccount | null }) {
  const { t, i18n } = useTranslation();
  const errorText = useErrorText();
  const khata = useQuery({ queryKey: ["khata", farmerId], queryFn: () => call<FarmerKhata>(`/api/khata/${farmerId}`) });
  const data = khata.data;
  return (
    <div className="grid gap-5">
      <Link href="/office/khata" className="inline-flex min-h-11 items-center gap-2 justify-self-start font-semibold text-brand-700">
        <ArrowLeft aria-hidden className="size-5" /> {t("khata.back")}
      </Link>
      {khata.isPending && <p>{t("jobs.loading")}</p>}
      <Problem text={khata.isError ? errorText(khata.error) : undefined} />
      {data && (
        <>
          <header className={`${ui.card} p-4 sm:p-6`}>
            <h1 className="text-2xl font-bold">{data.farmer.name}</h1>
            <p className="text-muted">
              {(i18n.language === "hi" && data.farmer.villageNameHi) || data.farmer.villageName}, <a className="underline" href={`tel:${data.farmer.phone}`}>{data.farmer.phone}</a>
            </p>
            <dl className="balance-summary mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {[[t("khata.billed"), rupees(data.farmer.billed)], [t("khata.paid"), rupees(data.farmer.paid)],
                Number(data.farmer.due) < 0 ? [t("khata.advanceLabel"), rupees(-Number(data.farmer.due))] : [t("khata.due"), rupees(data.farmer.due)]].map(([label, value]) => (
                <div key={label} className="rounded-xl border border-line p-3">
                  <dt className="text-sm text-muted">{label}</dt>
                  <dd className="text-xl font-bold">{value}</dd>
                </div>
              ))}
            </dl>
          </header>
          {data.jobs.length > 0 && <JobsToBill farmerId={farmerId} jobs={data.jobs} />}
          <PaymentForm farmerId={farmerId} due={data.farmer.due} upi={upi} />
          <Bills invoices={data.invoices} today={today} />
          <section className={`${ui.card} p-4 sm:p-6`}>
            <h2 className="text-lg font-bold">{t("khata.payments")}</h2>
            {data.payments.length === 0 && <p className="mt-2 text-muted">{t("khata.noPayments")}</p>}
            <ul className="mt-2 divide-y divide-line">
              {data.payments.map((payment) => (
                <PaymentLine key={payment.id} payment={payment} />
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}

function PaymentLine({ payment }: { payment: KhataPayment }) {
  const { t } = useTranslation();
  const { busy, problem, run, setFields, errorOf } = useKhataAction();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  function cancel(event: FormEvent) {
    event.preventDefault();
    const checked = voidSchema.safeParse({ reason });
    if (!checked.success) return setFields({ reason: checked.error.issues[0]!.message });
    void run(() => call(`/api/payments/${payment.id}/cancel`, { body: checked.data }));
  }
  return (
    <li className="py-3">
      <div className="flex flex-wrap justify-between gap-2">
        <span>
          {t(`khata.method.${payment.method}`)}{payment.reference && ` · ${payment.reference}`}
          <span className="block text-sm text-muted"><When at={payment.receivedAt} />, {t("khata.takenBy", { name: payment.receivedBy })}</span>
          {payment.cancelReason && <span className="block text-sm text-danger">{t("khata.bill.voidReason", { reason: payment.cancelReason })}</span>}
        </span>
        <strong className={payment.cancelReason ? "text-muted line-through" : ""}>{rupees(payment.amount)}</strong>
      </div>
      {!payment.cancelReason && !open && (
        <button type="button" className="min-h-11 text-sm font-medium text-danger underline" onClick={() => setOpen(true)}>{t("khata.pay.wrong")}</button>
      )}
      {!payment.cancelReason && open && (
        <form className="mt-2 grid gap-3 rounded-xl border border-line p-3" noValidate onSubmit={cancel}>
          <p className="text-sm text-muted">{t("khata.pay.wrongHelp")}</p>
          <Field label={t("khata.bill.why")} name="reason" value={reason} onChange={setReason} error={errorOf("reason")} />
          <Problem text={problem} />
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={`${ui.secondary} text-danger`} disabled={busy}>{t(busy ? "auth.wait" : "khata.pay.wrongSave")}</button>
            <button type="button" className={ui.secondary} disabled={busy} onClick={() => setOpen(false)}>{t("jobs.farmer.cancel")}</button>
          </div>
        </form>
      )}
    </li>
  );
}

function JobsToBill({ farmerId, jobs }: { farmerId: number; jobs: BillJob[] }) {
  const { t, i18n } = useTranslation();
  const { busy, problem, run } = useKhataAction();
  const [left, setLeft] = useState<number[]>([]);
  const hindi = i18n.language === "hi";
  const keyOf = (job: BillJob) => job.parts[0]!.bookingId;
  const chosen = jobs.filter((job) => job.ready && !left.includes(keyOf(job)));
  const total = chosen.reduce((sum, job) => sum + Math.round(Number(job.total) * 100), 0) / 100;
  const make = () =>
    run(() => call("/api/invoices", { body: { farmerId, jobCardIds: chosen.flatMap((job) => job.parts.filter((part) => part.invoiceId === null).map((part) => part.jobCardId)) } }));
  return (
    <section className={`${ui.card} p-4 sm:p-6`}>
      <h2 className="text-lg font-bold">{t("khata.jobs.title")}</h2>
      <ul className="mt-3 grid gap-3">
        {jobs.map((job) => (
          <li key={keyOf(job)} className="rounded-xl border border-line p-3">
            <label className="flex items-start gap-3">
              <input
                type="checkbox" className="mt-1 size-5 shrink-0 accent-brand-600" disabled={!job.ready} checked={job.ready && !left.includes(keyOf(job))}
                onChange={(event) => setLeft((old) => (event.target.checked ? old.filter((id) => id !== keyOf(job)) : [...old, keyOf(job)]))}
              />
              <span className="grid flex-1 gap-1">
                {job.parts.map((part) => (
                  <span key={part.bookingId} className="flex flex-wrap justify-between gap-x-4">
                    <span>
                      <span className="font-semibold">{(hindi && part.serviceNameHi) || part.serviceName}</span>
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
                      {part.doneAt && <Link href={`/office/review/${part.bookingId}`} className="text-sm font-medium text-brand-700 underline">{t("review.open")}</Link>}
                    </span>
                    {part.amount && <strong>{rupees(part.amount)}</strong>}
                  </span>
                ))}
                {!job.ready && <span className="rounded-lg bg-gold-50 p-2 text-sm text-gold-700">{t("khata.jobs.wait")}</span>}
                {job.acresWarning && <span className="rounded-lg bg-gold-50 p-2 text-sm font-medium text-gold-700">{t("khata.jobs.acres", job.acresWarning)}</span>}
              </span>
            </label>
          </li>
        ))}
      </ul>
      <Problem text={problem} />
      {jobs.some((job) => job.ready) && (
        <button type="button" className={`${ui.primary} mt-4`} disabled={busy || chosen.length === 0} onClick={() => void make()}>
          {busy ? t("auth.wait") : t("khata.jobs.make", { amount: rupees(total) })}
        </button>
      )}
    </section>
  );
}

function PaymentForm({ farmerId, due, upi }: { farmerId: number; due: string; upi: UpiAccount | null }) {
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
  return (
    <section className={`${ui.card} p-4 sm:p-6`}>
      <h2 className="text-lg font-bold">{t("khata.pay.title")}</h2>
      <p className="text-sm text-muted">{t("khata.pay.help")}</p>
      <form className="mt-3 grid gap-4" noValidate onSubmit={(event) => void send(event)}>
        <div className="flex flex-wrap gap-2" role="group" aria-label={t("khata.pay.how")}>
          {PAYMENT_METHODS.map((option) => (
            <button key={option} type="button" aria-pressed={method === option} onClick={() => setMethod(option)}
              className={`min-h-12 flex-1 rounded-xl border px-4 font-medium ${method === option ? "border-brand-600 bg-brand-100" : "border-line bg-surface hover:bg-brand-50"}`}>
              {t(`khata.method.${option}`)}
            </button>
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("khata.pay.amount")} name="amount" value={amount} onChange={setAmount} error={errorOf("amount")} inputMode="decimal"
            hint={Number(due) > 0 ? t("khata.pay.owes", { amount: rupees(due) }) : undefined} />
          {method !== "cash" && <Field label={t(method === "upi" ? "khata.pay.upi" : "khata.pay.bank")} name="reference" value={reference} onChange={setReference} error={errorOf("reference")} />}
        </div>
        {method === "upi" && upi && <PayByUpi account={upi} farmerId={farmerId} amount={/^\d{1,8}(\.\d{1,2})?$/.test(amount.trim()) ? amount.trim() : due} staff />}
        <Problem text={problem} />
        {saved && <p role="status" className="rounded-xl bg-brand-50 p-3 font-medium">{saved}</p>}
        <button type="submit" className={`${ui.primary} justify-self-start`} disabled={busy}>{t(busy ? "auth.wait" : "khata.pay.save")}</button>
      </form>
    </section>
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
      {error && <span className="text-danger">{error}</span>}
    </label>
  );
}

function Bills({ invoices, today }: { invoices: Invoice[]; today: string }) {
  const { t } = useTranslation();
  return (
    <section className={`${ui.card} p-4 sm:p-6`}>
      <h2 className="text-lg font-bold">{t("khata.bills")}</h2>
      {invoices.length === 0 && <p className="mt-2 text-muted">{t("khata.noBills")}</p>}
      <div className="mt-3 grid gap-3">
        {invoices.map((bill, index) => <Bill key={bill.id} bill={bill} today={today} open={index === 0} />)}
      </div>
    </section>
  );
}

function Bill({ bill, today, open }: { bill: Invoice; today: string; open: boolean }) {
  const { t, i18n } = useTranslation();
  const hindi = i18n.language === "hi";
  const isVoid = bill.voidReason !== null;
  const left = Number(bill.total) - Number(bill.paid);
  const state = isVoid ? "void" : left <= 0 ? "paid" : bill.dueOn < today ? "late" : Number(bill.paid) > 0 ? "part" : "unpaid";
  const look = { void: "bg-canvas text-muted", paid: "bg-brand-100 text-brand-800", late: "bg-danger-50 text-danger", part: "bg-gold-50 text-gold-700", unpaid: "bg-gold-50 text-gold-700" }[state];
  return (
    <details className="rounded-xl border border-line" open={open}>
      <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 p-3">
        <span><strong>{bill.invoiceNo}</strong> <span className="text-sm text-muted"><Day day={bill.issuedOn} /></span></span>
        <span className="flex items-center gap-2"><span className={`rounded-full px-3 py-1 text-sm font-semibold ${look}`}>{t(`khata.bill.${state}`)}</span><strong className={isVoid ? "line-through" : ""}>{rupees(bill.total)}</strong></span>
      </summary>
      <div className="grid gap-3 border-t border-line p-3">
        <ul className="divide-y divide-line">
          {bill.lines.map((line) => (
            <li key={line.id} className="flex flex-wrap justify-between gap-x-4 py-2">
              <span>
                {line.job ? (
                  <>
                    <span className="font-semibold">{(hindi && line.job.serviceNameHi) || line.job.serviceName}</span>
                    {line.job.fieldLabel && `, ${line.job.fieldLabel}`}, {line.job.machineCode}, <Day day={line.job.doneAt} />
                    <span className="block text-sm text-muted">
                      {Number(line.rate) === 0
                        ? t("khata.bill.stuck")
                        : `${t("khata.work", { acres: line.job.acres ?? 0, hours: line.job.meterHours })} (${line.job.meterStart} → ${line.job.meterEnd})`}
                    </span>
                  </>
                ) : (
                  <span className="font-semibold">{line.description}</span>
                )}
                <span className="block text-sm">{line.quantity} {t(`khata.unit.${line.unit}`)} × {rupees(line.rate)}</span>
              </span>
              <strong>{rupees(line.amount)}</strong>
            </li>
          ))}
        </ul>
        <p className="text-sm text-muted">{t("khata.bill.noGst")}</p>
        {isVoid ? (
          <p className="text-sm">{t("khata.bill.voidReason", { reason: bill.voidReason })}</p>
        ) : (
          <>
            <p className="text-sm">
              {t("khata.bill.dueOn")} <Day day={bill.dueOn} />. {left > 0 ? t("khata.bill.left", { paid: rupees(bill.paid), left: rupees(left) }) : t("khata.bill.settled")}
            </p>
            <div className="flex flex-wrap items-start gap-2">
              <Link href={`/bill/${bill.id}`} className={ui.secondary}><Printer aria-hidden className="size-4" /> {t("bill.print")}</Link>
              <VoidBill id={bill.id} />
            </div>
          </>
        )}
      </div>
    </details>
  );
}

function VoidBill({ id }: { id: number }) {
  const { t } = useTranslation();
  const { busy, problem, run, setFields, errorOf } = useKhataAction();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  if (!open) return <button type="button" className={`${ui.secondary} justify-self-start text-danger`} onClick={() => setOpen(true)}>{t("khata.bill.void")}</button>;
  return (
    <form
      className="grid gap-3 rounded-xl bg-canvas p-3" noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const checked = voidSchema.safeParse({ reason });
        if (!checked.success) return setFields({ reason: checked.error.issues[0]!.message });
        void run(() => call(`/api/invoices/${id}/void`, { body: checked.data }));
      }}
    >
      <p className="text-sm">{t("khata.bill.voidHelp")}</p>
      <Field label={t("khata.bill.why")} name="reason" value={reason} onChange={setReason} error={errorOf("reason")} />
      <Problem text={problem} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={ui.primary} disabled={busy}>{t(busy ? "auth.wait" : "khata.bill.voidSave")}</button>
        <button type="button" className={ui.secondary} disabled={busy} onClick={() => setOpen(false)}>{t("jobs.farmer.cancel")}</button>
      </div>
    </form>
  );
}
