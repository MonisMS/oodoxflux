"use client";
import { useTranslation } from "react-i18next";
import { rupees } from "@/shared/money";
import type { AccountEntry } from "@/shared/schemas/accounts";
import { Empty, Paged } from "./kit";
import { When } from "./When";

/** What has happened on an operator's account, newest first. `mine`: the operator is the one reading. */
export function AccountEntries({ entries, mine = false }: { entries: AccountEntry[]; mine?: boolean }) {
  const { t } = useTranslation();
  const who = mine ? "mine" : "theirs";
  if (entries.length === 0) return <Empty>{t("accounts.none")}</Empty>;
  return (
    <Paged rows={entries} size={8}>{(page) => (
      <ul className="divide-y divide-line border-y border-line">
        {page.map((entry) => (
          <li key={entry.key} className="flex items-start justify-between gap-3 py-3">
            <div>
              <p className="font-medium">{t(`accounts.${who}.${entry.kind}`)}</p>
              <p className="text-sm text-muted">{entry.farmer && `${entry.farmer}, `}{entry.hours !== null && `${t("rates.hours", { hours: entry.hours })}, `}<When at={entry.at} /></p>
            </div>
            <span className="font-semibold whitespace-nowrap">{rupees(entry.amount)}</span>
          </li>
        ))}
      </ul>
    )}</Paged>
  );
}
