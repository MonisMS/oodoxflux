"use client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Day, Problem, useErrorText } from "@/app/(office)/office/khata/parts";
import { Field } from "@/components/Field";
import { Badge, Empty, Section, Paged } from "@/components/kit";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { useAction } from "@/lib/use-action";
import { indiaDay } from "@/shared/dates";
import { rupees } from "@/shared/money";
import type { PayBoard, PayRange, PayRow, Payout } from "@/shared/schemas/rates";
import { rowButton } from "./row";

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
    <div className="grid gap-10">
      <Section title={t("rates.pay")} note={t("rates.payHelp")}>
        {range && (
          <div className="mb-4 grid max-w-sm grid-cols-2 gap-3">
            <Field label={t("rates.fromDay")}><input name="from" type="date" className={ui.input} value={range.from} onChange={(event) => change({ from: event.target.value })} /></Field>
            <Field label={t("rates.toDay")} error={toError}><input name="to" type="date" className={ui.input} value={range.to} max={maxTo} onChange={(event) => change({ to: event.target.value })} /></Field>
          </div>
        )}
        <Problem text={pay.isError ? errorText(pay.error) : undefined} />
        {pay.isPending && <p className="text-muted">{t("jobs.loading")}</p>}
        {pay.data && !pay.isError && (pay.data.rows.length === 0 ? <Empty>{t("rates.noWork")}</Empty> : (
          <Paged rows={pay.data.rows}>{(page) => (
            <table className="data">
              <thead><tr><th>{t("portal.operator")}</th><th>{t("rates.hoursWage")}</th><th className="num">{t("bill.amount")}</th><th className="md:w-1/4" /></tr></thead>
              <tbody>{page.map((row) => <Operator key={`${row.operatorId}-${pay.data.range.from}-${pay.data.range.to}`} row={row} range={pay.data.range} stale={pay.isPlaceholderData}
                onSelectRange={(from) => setChosen({ from, to: maxTo < from ? from : maxTo })} />)}</tbody>
            </table>
          )}</Paged>
        ))}
      </Section>
      {pay.data && !pay.isError && pay.data.payouts.length > 0 && (
        <Section title={t("rates.payouts")}>
          <Paged rows={pay.data.payouts}>{(page) => (
            <table className="data">
              <thead><tr><th>{t("portal.operator")}</th><th>{t("bill.date")}</th><th className="num">{t("bill.amount")}</th><th className="md:w-1/4" /></tr></thead>
              <tbody>{page.map((payout) => <PayoutLine key={payout.id} payout={payout} />)}</tbody>
            </table>
          )}</Paged>
        </Section>
      )}
    </div>
  );
}

function Operator({ row, range, stale, onSelectRange }: { row: PayRow; range: PayRange; stale: boolean; onSelectRange: (from: string) => void }) {
  const { t } = useTranslation();
  const { busy, problem, run, errorOf } = useAction(KEY);
  const toError = errorOf("to");
  return (
    <tr>
      <td className="font-medium">{row.name}</td>
      <td className="text-muted">{t("rates.sum", { hours: row.hours, wage: rupees(row.wage) })}<span className="block text-sm">{t("rates.meterStuck", { meter: row.meterHours, stuck: row.stuckMinutes })}</span></td>
      <td className="num end font-semibold">{rupees(row.amount)}</td>
      <td className="num">
        {row.state === "ready" ? (
          <button type="button" className={rowButton} disabled={busy || stale || row.hours <= 0}
            onClick={() => window.confirm(t("rates.sure", { amount: rupees(row.amount), name: row.name })) && void run(() => call("/api/pay", { body: { operatorId: row.operatorId, ...range, amount: row.amount } }))}>{busy ? t("auth.wait") : t("rates.markPaid")}</button>
        ) : <span className="text-sm text-muted">{t(`rates.payState.${row.state}`)}</span>}
        {row.state === "paid" && row.firstUnpaid && (
          <button type="button" className={rowButton} onClick={() => onSelectRange(row.firstUnpaid!)}>{t("rates.fromUnpaid")}</button>
        )}
        <Problem text={problem ?? toError} />
      </td>
    </tr>
  );
}

function PayoutLine({ payout }: { payout: Payout }) {
  const { t } = useTranslation();
  const { busy, problem, run } = useAction(KEY);
  return (
    <tr>
      <td className="font-medium">{payout.name}</td>
      <td className="text-muted"><Day day={payout.from} /> – <Day day={payout.to} /> · {t("rates.hours", { hours: payout.hours })}</td>
      <td className="num end font-semibold">{rupees(payout.amount)}</td>
      <td className="num">
        {payout.paidAt ? <Badge tone="good">{t("rates.paid")}</Badge> : (
          <button type="button" className={rowButton} disabled={busy} onClick={() => window.confirm(t("rates.sure", { amount: rupees(payout.amount), name: payout.name })) && void run(() => call(`/api/pay/${payout.id}/paid`, { method: "POST" }))}>{busy ? t("auth.wait") : t("rates.markPaid")}</button>
        )}
        <Problem text={problem} />
      </td>
    </tr>
  );
}
