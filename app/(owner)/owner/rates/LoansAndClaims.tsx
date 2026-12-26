"use client";
import { useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Problem } from "@/app/(office)/office/khata/parts";
import { Field } from "@/components/Field";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { useAction } from "@/lib/use-action";
import { rupees } from "@/shared/money";
import type { Claim, Loan, RatesBoard } from "@/shared/schemas/rates";

const KEY = "rates";

/** With the year: loans and claims run for years. */
function FullDay({ day }: { day: string }) {
  const { i18n } = useTranslation();
  const text = new Date(`${day}T12:00:00+05:30`).toLocaleDateString(i18n.language === "hi" ? "hi-IN" : "en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });
  return <time dateTime={day}>{text}</time>;
}

export function LoansAndClaims({ board }: { board: RatesBoard }) {
  const { t } = useTranslation();
  return (
    <>
      <Section title={t("rates.loans")} help={t("rates.loansHelp")} add={t("rates.newLoan")} form={(close) => <NewLoan board={board} close={close} />}>
        {board.loans.map((loan) => <LoanLine key={loan.id} loan={loan} />)}
      </Section>
      <Section title={t("rates.claims")} help={t("rates.claimsHelp")} add={t("rates.newClaim")} form={(close) => <NewClaim board={board} close={close} />}>
        {board.claims.map((claim) => <ClaimLine key={`${claim.id}-${claim.status}`} claim={claim} />)}
      </Section>
    </>
  );
}

function Section({ title, help, add, form, children }: { title: string; help: string; add: string; form: (close: () => void) => ReactNode; children: ReactNode }) {
  const [adding, setAdding] = useState(false);
  return (
    <section className={`${ui.card} p-4 sm:p-6`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">{title}</h2>
        <button type="button" className={ui.secondary} aria-expanded={adding} onClick={() => setAdding(!adding)}>{add}</button>
      </div>
      <p className="text-sm text-muted">{help}</p>
      {adding && form(() => setAdding(false))}
      <ul className="mt-2 divide-y divide-line">{children}</ul>
    </section>
  );
}

function LoanLine({ loan }: { loan: Loan }) {
  const { t } = useTranslation();
  const { busy, problem, run } = useAction(KEY);
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span>
          <strong>{loan.machine}</strong> · {loan.lender}
          <span className="block text-sm text-muted">{t("rates.loanOf", { amount: rupees(loan.principal) })} · {t("rates.lastEmi")} <FullDay day={loan.lastOn} /></span>
        </span>
        <span className="flex flex-wrap items-center gap-3">
          <span className="text-right">
            <strong>{rupees(loan.emi)}</strong>
            {loan.dueOn && <span className={`block text-sm ${loan.late ? "font-semibold text-danger" : "text-muted"}`}>{t(loan.late ? "rates.late" : "rates.due")} <FullDay day={loan.dueOn} /></span>}
          </span>
          {loan.dueOn ? (
            <button type="button" className={ui.primary} disabled={busy} onClick={() => window.confirm(t("rates.sure", { amount: rupees(loan.emi), name: loan.lender })) && void run(() => call(`/api/loans/${loan.id}/pay`, { body: { dueOn: loan.dueOn } }))}>{busy ? t("auth.wait") : t("rates.markPaid")}</button>
          ) : <span className="text-sm text-muted">{t("rates.allPaid")}</span>}
        </span>
      </div>
      <Problem text={problem} />
    </li>
  );
}

function ClaimLine({ claim }: { claim: Claim }) {
  const { t } = useTranslation();
  const { busy, problem, run, errorOf } = useAction(KEY);
  const move = (to: string, amount?: FormDataEntryValue | null) => void run(() => call(`/api/claims/${claim.id}/move`, { body: { to, amount } }));
  const receive = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    move("received", new FormData(event.currentTarget).get("amount"));
  };
  const date = claim.receivedOn ?? claim.approvedOn ?? claim.submittedOn;
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span>
          <strong>{claim.machine}</strong> · {claim.scheme}
          <span className="block text-sm text-muted">{t("rates.claimSum", { percent: claim.percent, cost: rupees(claim.cost) })}</span>
        </span>
        <span className="text-right">
          <strong>{rupees(claim.received ?? claim.amount)}</strong>
          <span className={`block text-sm ${claim.status === "rejected" ? "text-danger" : "text-muted"}`}>{t(`rates.claim.${claim.status}`)}{date && claim.status !== "rejected" && <> <FullDay day={date} /></>}</span>
        </span>
      </div>
      <div className="mt-2 flex flex-wrap items-end gap-2">
        {claim.status === "draft" && <button type="button" className={ui.secondary} disabled={busy} onClick={() => move("submitted")}>{t("rates.move.submitted")}</button>}
        {claim.status === "submitted" && <button type="button" className={ui.secondary} disabled={busy} onClick={() => move("approved")}>{t("rates.move.approved")}</button>}
        {claim.status === "approved" && (
          <form className="flex flex-wrap items-end gap-2" onSubmit={receive} noValidate>
            <Field label={t("rates.receivedAmount")} error={errorOf("amount")}><input name="amount" inputMode="decimal" className={ui.input} defaultValue={Number(claim.amount)} /></Field>
            <button type="submit" className={ui.primary} disabled={busy}>{t("rates.move.received")}</button>
          </form>
        )}
        {(claim.status === "submitted" || claim.status === "approved") && <button type="button" className={ui.secondary} disabled={busy} onClick={() => move("rejected")}>{t("rates.move.rejected")}</button>}
      </div>
      <Problem text={problem} />
    </li>
  );
}

function NewLoan({ board, close }: { board: RatesBoard; close: () => void }) {
  const { t } = useTranslation();
  const { busy, problem, run, errorOf } = useAction(KEY);
  return (
    <AddForm busy={busy} problem={problem} submit={(body) => void run(() => call("/api/loans", { body }), close)}>
      <MachineSelect board={board} />
      <Field label={t("rates.lender")} error={errorOf("lender")}><input name="lender" className={ui.input} maxLength={120} /></Field>
      <Field label={t("rates.principal")} error={errorOf("principal")}><input name="principal" inputMode="decimal" className={ui.input} /></Field>
      <Field label={t("rates.emi")} error={errorOf("emi")}><input name="emi" inputMode="decimal" className={ui.input} /></Field>
      <Field label={t("rates.firstOn")} error={errorOf("firstOn")}><input name="firstOn" type="date" className={ui.input} /></Field>
      <Field label={t("rates.lastOn")} error={errorOf("lastOn")}><input name="lastOn" type="date" className={ui.input} /></Field>
    </AddForm>
  );
}

function NewClaim({ board, close }: { board: RatesBoard; close: () => void }) {
  const { t } = useTranslation();
  const { busy, problem, run, errorOf } = useAction(KEY);
  return (
    <AddForm busy={busy} problem={problem} submit={(body) => void run(() => call("/api/claims", { body }), close)}>
      <MachineSelect board={board} />
      <Field label={t("rates.scheme")} error={errorOf("scheme")}><input name="scheme" className={ui.input} maxLength={120} /></Field>
      <Field label={t("rates.cost")} error={errorOf("cost")}><input name="cost" inputMode="decimal" className={ui.input} /></Field>
      <Field label={t("rates.percent")} error={errorOf("percent")}><input name="percent" inputMode="decimal" className={ui.input} defaultValue={40} /></Field>
    </AddForm>
  );
}

function MachineSelect({ board }: { board: RatesBoard }) {
  const { t } = useTranslation();
  return <Field label={t("rates.machine")}><select name="machineId" className={ui.input}>{board.machines.map((machine) => <option key={machine.id} value={machine.id}>{machine.code}</option>)}</select></Field>;
}

function AddForm({ busy, problem, submit, children }: { busy: boolean; problem: string; submit: (body: Record<string, FormDataEntryValue>) => void; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <form className="mt-3 grid gap-3 rounded-xl bg-brand-50 p-4 sm:grid-cols-2" noValidate onSubmit={(event) => { event.preventDefault(); submit(Object.fromEntries(new FormData(event.currentTarget))); }}>
      {children}
      <div className="grid gap-2 sm:col-span-2">
        <Problem text={problem} />
        <div><button type="submit" className={ui.primary} disabled={busy}>{busy ? t("auth.wait") : t("rates.save")}</button></div>
      </div>
    </form>
  );
}
