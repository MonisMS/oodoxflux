"use client";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { AccountEntries, BalanceSum } from "@/components/AccountEntries";
import { Notice, PageHeader, Section } from "@/components/kit";
import { When } from "@/components/When";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { useAction } from "@/lib/use-action";
import { rupees } from "@/shared/money";
import type { AccountPage } from "@/shared/schemas/accounts";
import { upiLink } from "@/shared/upi";
import { next, other, Problem, useProblemText } from "../parts";

/** What the operator has earned, and the farmers' cash they still have to give to the office. */
export function MyAccount() {
  const { t } = useTranslation();
  const problemText = useProblemText();
  const page = useQuery({ queryKey: ["my-account"], queryFn: () => call<AccountPage>("/api/accounts/me"), retry: false });
  const account = page.data?.account;
  const { busy, problem, run } = useAction("my-account");
  const balance = Number(account?.balance ?? 0);
  const amount = rupees((account?.balance ?? "0").replace("-", ""));
  const upi = account && page.data?.upi ? upiLink(page.data.upi, -balance, `Dharti ${account.name}`) : null;
  return (
    <div className="mx-auto grid max-w-xl gap-5 lg:max-w-none">
      <PageHeader title={t("menu.myAccount")} actions={<Link href="/op" className={`${ui.secondary} lg:hidden`}>{t("menu.myJobs")}</Link>} />
      {page.isPending && <p className="text-[1.0625rem] text-muted">{t("jobs.loading")}</p>}
      {page.isError && (
        <>
          <Problem text={problemText(page.error)} />
          <button type="button" className={other} onClick={() => void page.refetch()}>{t("jobs.retry")}</button>
        </>
      )}
      {account && page.data && (
        <div className="grid gap-5 xl:grid-cols-[26rem_minmax(0,1fr)] xl:items-start xl:gap-10">
          <div className="grid gap-5">
            <BalanceSum account={account} mine />
            {account.news?.kind === "officeAsks" && <Notice tone="warn"><p>{t("accounts.mine.officeAsks", { amount: rupees(account.news.amount) })}</p></Notice>}
            {balance > 0 && (account.news
              ? <Notice tone="good" role="status"><p>{t("accounts.mine.asked", { amount: rupees(account.news.amount) })} <When at={account.news.at} /></p></Notice>
              : <button type="button" className={next} disabled={busy} onClick={() => void run(() => call("/api/accounts/me/ask", { method: "POST" }))}>{busy ? t("auth.wait") : t("accounts.mine.ask", { amount })}</button>)}
            {balance < 0 && (account.news?.kind === "operatorGave"
              ? <Notice tone="good" role="status"><p>{t("accounts.mine.gaveSaved", { amount: rupees(account.news.amount) })} <When at={account.news.at} /></p></Notice>
              : (
                <div className="grid gap-3">
                  <p>{t("accounts.mine.how")}</p>
                  {upi && <a href={upi} className={other}>{t("upi.open")}</a>}
                  <button type="button" className={next} disabled={busy} onClick={() => window.confirm(t("accounts.mine.sureGave", { amount })) && void run(() => call("/api/accounts/me/gave", { method: "POST" }))}>{busy ? t("auth.wait") : t("accounts.mine.gave", { amount })}</button>
                </div>
              ))}
            <Problem text={problem} />
            <p className="text-muted">{t("accounts.mine.help")}</p>
          </div>
          <Section title={t("accounts.history")}><AccountEntries page={page.data} mine /></Section>
        </div>
      )}
    </div>
  );
}
