"use client";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { AccountEntries } from "@/components/AccountEntries";
import { Notice, PageHeader, Section, Stats } from "@/components/kit";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { rupees } from "@/shared/money";
import type { AccountPage } from "@/shared/schemas/accounts";
import { other, Problem, useProblemText } from "../parts";

/** What the operator has earned, and the farmers' cash they still have to give to the office. */
export function MyAccount() {
  const { t } = useTranslation();
  const problemText = useProblemText();
  const page = useQuery({ queryKey: ["my-account"], queryFn: () => call<AccountPage>("/api/accounts/me"), retry: false });
  const account = page.data?.account;
  const balance = Number(account?.balance ?? 0);
  return (
    <div className="mx-auto grid max-w-xl gap-5">
      <PageHeader title={t("menu.myAccount")} actions={<Link href="/op" className={ui.secondary}>{t("menu.myJobs")}</Link>} />
      {page.isPending && <p className="text-[1.0625rem] text-muted">{t("jobs.loading")}</p>}
      {page.isError && (
        <>
          <Problem text={problemText(page.error)} />
          <button type="button" className={other} onClick={() => void page.refetch()}>{t("jobs.retry")}</button>
        </>
      )}
      {account && page.data && (
        <>
          <Notice tone={balance < 0 ? "warn" : balance > 0 ? "good" : "neutral"}>
            <p className="text-[1.0625rem] font-semibold">{t(balance < 0 ? "accounts.mine.youGive" : balance > 0 ? "accounts.mine.youGet" : "accounts.settled", { amount: rupees(account.balance.replace("-", "")) })}</p>
          </Notice>
          <Stats items={[
            { label: t("accounts.mine.pay"), value: rupees(account.pay), note: account.hours > 0 ? t("rates.sum", { hours: account.hours, wage: rupees(account.wage) }) : undefined, tone: "good" },
            { label: t("accounts.mine.cash"), value: rupees(account.cash), tone: Number(account.cash) > 0 ? "warn" : undefined },
          ]} />
          <p className="text-muted">{t("accounts.mine.help")}</p>
          <Section title={t("accounts.history")}><AccountEntries entries={page.data.entries} mine /></Section>
        </>
      )}
    </div>
  );
}
