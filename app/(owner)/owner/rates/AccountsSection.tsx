"use client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Problem, useErrorText } from "@/app/(office)/office/khata/parts";
import { AccountEntries, BalanceSum } from "@/components/AccountEntries";
import { Badge, Empty, Paged, Section, Sheet, Stats } from "@/components/kit";
import { When } from "@/components/When";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { useAction } from "@/lib/use-action";
import { rupees } from "@/shared/money";
import type { AccountPage, OperatorAccount } from "@/shared/schemas/accounts";
import { rowButton } from "./row";

const KEY = "accounts";
const plain = (amount: string) => rupees(amount.replace("-", ""));

/** Pay and field cash of every operator, side by side, so only the difference has to change hands. */
export function AccountsSection() {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const [open, setOpen] = useState<number | null>(null);
  const list = useQuery({ queryKey: [KEY], queryFn: () => call<OperatorAccount[]>("/api/accounts") });
  const sum = (sign: number) => (list.data ?? []).reduce((total, account) => total + Math.max(0, sign * Math.round(Number(account.balance) * 100)), 0) / 100;
  const chosen = list.data?.find((account) => account.id === open);
  return (
    <Section title={t("accounts.title")} note={t("accounts.help")}>
      <Problem text={list.isError ? errorText(list.error) : undefined} />
      {list.isPending && <p className="text-muted">{t("jobs.loading")}</p>}
      {list.data && list.data.length > 0 && (
        <div className="mb-5"><Stats items={[
          { label: t("accounts.totalGive"), value: rupees(sum(-1)), tone: "warn" },
          { label: t("accounts.totalGet"), value: rupees(sum(1)), tone: "good" },
          { label: t("accounts.toAnswer"), value: list.data.filter((account) => account.news && account.news.kind !== "officeAsks").length },
        ]} /></div>
      )}
      {list.data && (list.data.length === 0 ? <Empty>{t("rates.noWork")}</Empty> : (
        <Paged rows={list.data}>{(page) => (
          <table className="data">
            <thead><tr><th>{t("portal.operator")}</th><th className="num">{t("accounts.pay")}</th><th className="num">{t("accounts.cash")}</th><th className="num">{t("accounts.balance")}</th><th /></tr></thead>
            <tbody>
              {page.map((account) => (
                <tr key={account.id}>
                  <td className="font-medium">{account.name}</td>
                  <td data-label={t("accounts.pay")} className="num">{rupees(account.pay)}</td>
                  <td data-label={t("accounts.cash")} className="num">{rupees(account.cash)}</td>
                  <td data-label={t("accounts.balance")} className="num"><Balance account={account} /><News account={account} /></td>
                  <td className="num whitespace-nowrap">{Number(account.balance) < 0 && <><Ask account={account} className={rowButton} />{" "}</>}<button type="button" className={rowButton} aria-haspopup="dialog" onClick={() => setOpen(account.id)}>{t("accounts.open")}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}</Paged>
      ))}
      <Sheet title={chosen?.name ?? ""} open={chosen !== undefined} onClose={() => setOpen(null)}>
        {chosen && <Account key={chosen.id} account={chosen} />}
      </Sheet>
    </Section>
  );
}

function Balance({ account }: { account: OperatorAccount }) {
  const { t } = useTranslation();
  const balance = Number(account.balance);
  if (balance === 0) return <Badge>{t("accounts.settled")}</Badge>;
  return <Badge tone={balance < 0 ? "warn" : "good"}>{t(balance < 0 ? "accounts.theyGive" : "accounts.weGive", { amount: plain(account.balance) })}</Badge>;
}

/** Opens WhatsApp with the message ready, and shows the request on the operator's own page. */
function Ask({ account, className }: { account: OperatorAccount; className: string }) {
  const { t, i18n } = useTranslation();
  const { run } = useAction(KEY);
  // Messages to operators are always in Hindi, as to farmers.
  const text = i18n.getFixedT("hi")("accounts.message", { name: account.name, cash: rupees(account.cash), pay: rupees(account.pay), amount: plain(account.balance) });
  return (
    <a className={className} href={`https://wa.me/91${account.phone}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer"
      onClick={() => void run(() => call(`/api/accounts/${account.id}/ask`, { method: "POST" }))}>{t("accounts.ask")}</a>
  );
}

function News({ account }: { account: OperatorAccount }) {
  const { t } = useTranslation();
  if (!account.news) return null;
  return <p className="text-sm font-medium text-gold-700">{t(`accounts.news.${account.news.kind}`, { amount: rupees(account.news.amount) })}, <When at={account.news.at} /></p>;
}

function Account({ account }: { account: OperatorAccount }) {
  const { t } = useTranslation();
  const { busy, problem, run } = useAction(KEY);
  const page = useQuery({ queryKey: [KEY, account.id], queryFn: () => call<AccountPage>(`/api/accounts/${account.id}`) });
  const balance = Number(account.balance);
  const nothing = Number(account.pay) === 0 && Number(account.cash) === 0;
  const amount = plain(account.balance);
  const sure = t(balance < 0 ? "accounts.sureReceived" : balance > 0 ? "accounts.surePaid" : "accounts.sureEven", { amount, name: account.name });
  return (
    <div className="grid gap-6">
      <BalanceSum account={account} />

      <div className="grid justify-items-start gap-3">
        <News account={account} />
        {account.working && <p className="text-sm text-muted">{t("accounts.working")}</p>}
        <div className="flex flex-wrap gap-2">
          {!nothing && (
            <button type="button" className={ui.primary} disabled={busy || account.working}
              onClick={() => window.confirm(sure) && void run(() => call(`/api/accounts/${account.id}/settle`, { body: { pay: account.pay, cash: account.cash } }))}>
              {busy ? t("auth.wait") : t(balance < 0 ? "accounts.received" : balance > 0 ? "accounts.paid" : "accounts.settle", { amount })}
            </button>
          )}
          {balance < 0 && <Ask account={account} className={ui.secondary} />}
        </div>
        {!nothing && <p className="text-sm text-muted">{t("accounts.settleHelp")}</p>}
        <Problem text={problem} />
      </div>
      <div className="grid gap-2">
        <h3 className="font-semibold">{t("accounts.history")}</h3>
        {page.isPending && <p className="text-muted">{t("jobs.loading")}</p>}
        {page.data && <AccountEntries page={page.data} />}
      </div>
    </div>
  );
}
