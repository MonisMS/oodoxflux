"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { rupees } from "@/shared/money";
import { fieldCashSchema, type FieldCash } from "@/shared/schemas/billing";
import { Field, Panel, Problem, useProblemText } from "../../parts";

/** Cash the farmer gives in the field. It counts as paid at once, and the operator hands it to the office later. */
export function CashPanel({ jobId }: { jobId: number }) {
  const { t } = useTranslation();
  const problemText = useProblemText();
  const queries = useQueryClient();
  const path = `/api/jobs/${jobId}/cash`;
  const cash = useQuery({ queryKey: ["job-cash", jobId], queryFn: () => call<FieldCash[]>(path) });
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [problem, setProblem] = useState("");
  async function send(event: FormEvent) {
    event.preventDefault();
    setProblem("");
    const checked = fieldCashSchema.safeParse({ amount, key });
    setError(checked.success ? "" : t(checked.error.issues[0]!.message));
    if (!checked.success) return;
    setBusy(true);
    try {
      queries.setQueryData(["job-cash", jobId], await call<FieldCash[]>(path, { body: checked.data }));
      setKey(crypto.randomUUID());
      setAmount("");
      setOpen(false);
    } catch (failure) {
      setProblem(problemText(failure));
      if (failure instanceof ApiError && failure.fields.amount) setError(t(failure.fields.amount));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Panel title={t("khata.field.title")}>
      <ul className="grid gap-1 text-lg empty:hidden">
        {cash.data?.map((row) => (
          <li key={row.id}><strong>{rupees(row.amount)}</strong> · {t(row.handedOver ? "khata.field.given" : "khata.field.withYou")}</li>
        ))}
      </ul>
      {!open && <button type="button" className={`${ui.secondary} min-h-14 text-lg`} onClick={() => setOpen(true)}>{t("khata.field.add")}</button>}
      {open && (
        <form className="grid gap-4" noValidate onSubmit={(event) => void send(event)}>
          <Field name="cash" inputMode="decimal" label={t("khata.pay.amount")} value={amount} onChange={(event) => setAmount(event.target.value)} error={error} />
          {Number(amount) > 0 && <p className="text-2xl font-bold">{rupees(amount)}</p>}
          <Problem text={problem} />
          <button type="submit" className={`${ui.primary} min-h-16 w-full text-xl`} disabled={busy}>{t(busy ? "auth.wait" : "khata.field.save")}</button>
        </form>
      )}
    </Panel>
  );
}
