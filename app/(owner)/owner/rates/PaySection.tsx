"use client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Day, Problem, useErrorText } from "@/app/(office)/office/khata/parts";
import { Field } from "@/components/Field";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { useAction } from "@/lib/use-action";
import { indiaDay } from "@/shared/dates";
import { rupees } from "@/shared/money";
import type { PayBoard, PayRange, PayRow, Payout } from "@/shared/schemas/rates";

const KEY = "pay";

export function PaySection() {
  const { t } = useTranslation();
  const errorText = useErrorText();
  /** Null until the owner picks dates: the server then starts after the last payout. */
  const [chosen, setChosen] = useState<PayRange | null>(null);
  const pay = useQuery({
    queryKey: [KEY, chosen],
    queryFn: () => call<PayBoard>(`/api/pay${chosen ? `?from=${chosen.from}&to=${chosen.to}` : ""}`),
    placeholderData: keepPreviousData,
  });
  const range = chosen ?? pay.data?.range;
  const [maxTo] = useState(() => indiaDay(Date.now() - 86_400_000));
  const toError = pay.isError && pay.error instanceof ApiError && pay.error.fields.to ? t(pay.error.fields.to) : undefined;
  const change = (part: Partial<PayRange>) => range && setChosen({ ...range, ...part });
  return (
    <section className={`${ui.card} p-4 sm:p-6`}>
      <h2 className="text-lg font-bold">{t("rates.pay")}</h2>
      <p className="text-sm text-muted">{t("rates.payHelp")}</p>
      {range && (
        <div className="mt-3 grid max-w-md grid-cols-2 gap-3">
          <Field label={t("rates.fromDay")}><input type="date" className={ui.input} value={range.from} onChange={(event) => change({ from: event.target.value })} /></Field>
          <Field label={t("rates.toDay")} error={toError}><input type="date" className={ui.input} value={range.to} max={maxTo} onChange={(event) => change({ to: event.target.value })} /></Field>
        </div>
      )}
      <div className="mt-3"><Problem text={pay.isError ? errorText(pay.error) : undefined} /></div>
      {pay.data && !pay.isError && (
        <>
          {pay.data.rows.length === 0 && <p>{t("rates.noWork")}</p>}
          <ul className="divide-y divide-line">
            {pay.data.rows.map((row) => (
              <Operator
                key={`${row.operatorId}-${pay.data.range.from}-${pay.data.range.to}`}
                row={row}
                range={pay.data.range}
                stale={pay.isPlaceholderData}
                onSelectRange={(nextFrom) => setChosen({ from: nextFrom, to: maxTo < nextFrom ? nextFrom : maxTo })}
              />
            ))}
          </ul>
          <h3 className="mt-5 font-bold">{t("rates.payouts")}</h3>
          <ul className="divide-y divide-line">{pay.data.payouts.map((payout) => <PayoutLine key={payout.id} payout={payout} />)}</ul>
        </>
      )}
    </section>
  );
}

function Operator({ row, range, stale, onSelectRange }: { row: PayRow; range: PayRange; stale: boolean; onSelectRange: (from: string) => void }) {
  const { t } = useTranslation();
  const { busy, problem, run, errorOf } = useAction(KEY);
  const toError = errorOf("to");
  return (
    <li className="py-2">
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-3">
        <span>
          <strong>{row.name}</strong>
          <span className="block text-sm text-muted">{t("rates.sum", { hours: row.hours, wage: rupees(row.wage) })}</span>
          <span className="block text-xs text-muted">{t("rates.meterStuck", { meter: row.meterHours, stuck: row.stuckMinutes })}</span>
        </span>
        <span className="flex flex-wrap items-center gap-3">
          <strong>{rupees(row.amount)}</strong>
          {row.state === "ready" ? (
            <button type="button" className={ui.primary} disabled={busy || stale || row.hours <= 0}
              onClick={() => void run(() => call("/api/pay", { body: { operatorId: row.operatorId, ...range, amount: row.amount } }))}>{busy ? t("auth.wait") : t("rates.markPaid")}</button>
          ) : (
            <span className="flex items-center gap-2 text-sm text-muted">
              {t(`rates.payState.${row.state}`)}
              {row.state === "paid" && row.firstUnpaid && row.firstUnpaid > range.from && (
                <button type="button" className="font-semibold text-brand-700 underline" onClick={() => onSelectRange(row.firstUnpaid!)}>
                  {t("rates.fromUnpaid")}
                </button>
              )}
            </span>
          )}
        </span>
      </div>
      <Problem text={problem} />
      {toError && <p role="alert" className="text-sm text-danger">{toError}</p>}
    </li>
  );
}

function PayoutLine({ payout }: { payout: Payout }) {
  const { t } = useTranslation();
  const { busy, problem, run } = useAction(KEY);
  return (
    <li className="py-2">
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-3">
        <span>
          {payout.name}
          <span className="block text-sm text-muted"><Day day={payout.from} /> – <Day day={payout.to} /> · {t("rates.hours", { hours: payout.hours })}</span>
        </span>
        <span className="flex flex-wrap items-center gap-3">
          <strong>{rupees(payout.amount)}</strong>
          {payout.paidAt ? <span className="text-sm text-muted">{t("rates.paid")}</span> : (
            <button type="button" className={ui.primary} disabled={busy} onClick={() => void run(() => call(`/api/pay/${payout.id}/paid`, { method: "POST" }))}>{busy ? t("auth.wait") : t("rates.markPaid")}</button>
          )}
        </span>
      </div>
      <Problem text={problem} />
    </li>
  );
}
