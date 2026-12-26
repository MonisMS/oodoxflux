"use client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { ExcelButton } from "@/components/ExcelButton";
import { RemindersButton } from "@/components/RemindersButton";
import { When } from "@/components/When";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { rupees } from "@/shared/money";
import type { CashWithOperator, KhataList as List } from "@/shared/schemas/billing";
import { Day, Problem, useErrorText, useKhataAction } from "./parts";

export function KhataList() {
  const { t, i18n } = useTranslation();
  const errorText = useErrorText();
  const [overdue, setOverdue] = useState(false);
  const [search, setSearch] = useState("");
  const list = useQuery({
    queryKey: ["khata", "list", search],
    queryFn: () => call<List>(`/api/khata?search=${encodeURIComponent(search)}`),
    placeholderData: keepPreviousData,
  });
  const find = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSearch(String(new FormData(event.currentTarget).get("search")).trim());
  };
  return (
    <div className="grid gap-5">
      <header>
        <h1 className="text-2xl font-bold">{t("khata.title")}</h1>
        <p className="mt-1 text-muted">{t("khata.intro")}</p>
      </header>
      {list.data && list.data.cash.length > 0 && <Cash cash={list.data.cash} />}
      <RemindersButton />
      <ExcelButton href="/api/khata/export" />
      <section className={`${ui.card} p-4 sm:p-6`}>
        <form className="flex flex-wrap items-end gap-3" role="search" onSubmit={find}>
          <label className="grid min-w-56 flex-1 gap-1.5 text-sm font-medium">
            {t("khata.search")}
            <input name="search" type="search" className={ui.input} maxLength={60} autoComplete="off" />
          </label>
          <button type="submit" className={ui.primary}>{t("khata.find")}</button>
        </form>
        <Problem text={list.isError ? errorText(list.error) : undefined} />
        {list.isPending && <p className="mt-4">{t("jobs.loading")}</p>}
        {list.data?.farmers.length === 0 && <p className="mt-4">{t("khata.nobody")}</p>}
        {list.data && <label className="flex min-h-12 items-center gap-2 font-medium">
          <input type="checkbox" checked={overdue} onChange={e=>setOverdue(e.target.checked)} className="size-5" />
          {t("khata.overdue")} · {list.data.farmers.filter(f=>f.overdueSince).length}
        </label>}
        <ul className="mt-2 divide-y divide-line">
          {list.data?.farmers.filter(f=>!overdue||f.overdueSince).map((farmer) => (
            <li key={farmer.id}>
              <Link href={`/office/khata/${farmer.id}`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg px-1 py-3 hover:bg-brand-50">
                <span>
                  <span className="block font-semibold">{farmer.name}</span>
                  <span className="text-sm text-muted">{(i18n.language === "hi" && farmer.villageNameHi) || farmer.villageName}, {farmer.phone}</span>
                </span>
                <span className="flex flex-wrap items-center gap-2 text-sm">
                  {farmer.readyJobs > 0 && <span className="rounded-full bg-gold-50 px-3 py-1 font-semibold text-gold-700">{t("khata.toBill", { count: farmer.readyJobs })}</span>}
                  {farmer.overdueSince && <span className="rounded-full bg-danger-50 px-3 py-1 font-semibold text-danger">{t("khata.overdue")} <Day day={farmer.overdueSince} /></span>}
                  <Due due={farmer.due} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Due({ due }: { due: string }) {
  const { t } = useTranslation();
  const value = Number(due);
  return <strong className="text-right text-lg text-brand-800">{value < 0 ? t("khata.advance", { amount: rupees(-value) }) : rupees(due)}</strong>;
}

function Cash({ cash }: { cash: CashWithOperator[] }) {
  const { t } = useTranslation();
  const { busy, problem, run } = useKhataAction();
  return (
    <section className={`${ui.card} p-4 sm:p-6`}>
      <h2 className="text-lg font-bold">{t("khata.cash.title")}</h2>
      <p className="text-sm text-muted">{t("khata.cash.help")}</p>
      <ul className="mt-3 divide-y divide-line">
        {cash.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <span>
              <strong>{rupees(row.amount)}</strong> · {row.operator}
              <span className="block text-sm text-muted">{t("khata.cash.from", { name: row.farmerName })}, <When at={row.collectedAt} /></span>
            </span>
            <button type="button" className={ui.secondary} disabled={busy} onClick={() => void run(() => call(`/api/field-cash/${row.id}/hand-over`, { method: "POST" }))}>
              {t("khata.cash.received")}
            </button>
          </li>
        ))}
      </ul>
      <Problem text={problem} />
    </section>
  );
}
