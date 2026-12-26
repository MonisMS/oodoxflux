"use client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Badge, Empty, Face, PageHeader, Section, Tabs, Paged } from "@/components/kit";
import { ExcelButton } from "@/components/ExcelButton";
import { RemindersButton } from "@/components/RemindersButton";
import { When } from "@/components/When";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { useUrlTab } from "@/lib/useUrlTab";
import { indiaDay } from "@/shared/dates";
import { rupees } from "@/shared/money";
import type { CashWithOperator, KhataList as List } from "@/shared/schemas/billing";
import { Day, Problem, useErrorText, useKhataAction } from "./parts";

export function KhataList() {
  const { t, i18n } = useTranslation();
  const errorText = useErrorText();
  const [show, setShow] = useUrlTab("show", ["all", "bill", "late", "promised"], "all");
  // In the address, so coming back from a farmer opens the same list.
  const params = useSearchParams();
  const search = params.get("find") ?? "";
  const list = useQuery({
    queryKey: ["khata", "list", search],
    queryFn: () => call<List>(`/api/khata?search=${encodeURIComponent(search)}`),
    placeholderData: keepPreviousData,
  });
  const find = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const query = new URLSearchParams(params);
    const text = String(new FormData(event.currentTarget).get("search")).trim();
    if (text) query.set("find", text);
    else query.delete("find");
    window.history.replaceState(null, "", `/office/khata${query.size ? `?${query}` : ""}`);
  };
  const farmers = list.data?.farmers.filter((farmer) => show === "all" || (show === "bill" ? farmer.readyJobs > 0 : show === "late" ? farmer.overdueSince : farmer.promisedOn)) ?? [];
  if (show === "promised") farmers.sort((a, b) => a.promisedOn!.localeCompare(b.promisedOn!));
  // Who has been late the longest is called first.
  if (show === "late") farmers.sort((a, b) => a.overdueSince!.localeCompare(b.overdueSince!));
  const owed = farmers.reduce((sum, farmer) => sum + Math.max(Number(farmer.due), 0), 0);
  const today = indiaDay(new Date());
  return (
    <div className="grid gap-8">
      <PageHeader title={t("khata.title")} note={t("khata.intro")} actions={<ExcelButton href="/api/khata/export" />} />
      {list.data && list.data.cash.length > 0 && <Cash cash={list.data.cash} />}
      <section>
        <Tabs
          label={t("khata.status")}
          value={show}
          items={[
            { value: "all", label: t("khata.all"), count: list.data?.farmers.length },
            { value: "bill", label: t("khata.needBill"), count: list.data?.farmers.filter((farmer) => farmer.readyJobs > 0).length },
            { value: "late", label: t("khata.late"), count: list.data?.farmers.filter((farmer) => farmer.overdueSince).length },
            { value: "promised", label: t("khata.promised"), count: list.data?.farmers.filter((farmer) => farmer.promisedOn).length },
          ]}
          onSelect={setShow}
        />
        <form className="my-4 flex flex-wrap items-center gap-2" role="search" onSubmit={find}>
          <div className="relative min-w-56 flex-1 sm:max-w-sm">
            <Search size={17} aria-hidden className="pointer-events-none absolute inset-y-0 left-3 my-auto text-muted" />
            <input defaultValue={search} name="search" type="search" aria-label={t("khata.search")} placeholder={t("khata.search")} className={`${ui.input} pl-9`} maxLength={60} autoComplete="off" />
          </div>
          <button type="submit" className={ui.secondary}>{t("khata.find")}</button>
          {owed > 0 && <p className="ml-auto text-sm text-muted max-sm:w-full"><strong className="text-base font-semibold text-ink">{rupees(owed)}</strong> {t("khata.owed", { count: farmers.length })}</p>}
        </form>
        <Problem text={list.isError ? errorText(list.error) : undefined} />
        {list.isPending && <p className="text-muted">{t("jobs.loading")}</p>}
        {list.data && farmers.length === 0 && <Empty>{t("khata.nobody")}</Empty>}
        {farmers.length > 0 && (
          <Paged key={`${show} ${search}`} rows={farmers}>{(page) => (
            <table className="data">
              <thead>
                <tr>
                  <th>{t("khata.farmer")}</th>
                  <th>{t("farmers.village")}</th>
                  <th>{t("auth.phone")}</th>
                  <th>{t("khata.status")}</th>
                  <th className="num">{t("khata.due")}</th>
                </tr>
              </thead>
              <tbody>
                {page.map((farmer) => (
                  <tr key={farmer.id} className="linked">
                    <td><span className="flex items-center gap-3"><Face name={farmer.name} /><span><Link href={`/office/khata/${farmer.id}`} className="whole font-medium">{farmer.name}</Link><span className="block text-sm text-muted md:hidden">{farmer.phone} · {(i18n.language === "hi" && farmer.villageNameHi) || farmer.villageName}</span></span></span></td>
                    <td className="wide-only">{(i18n.language === "hi" && farmer.villageNameHi) || farmer.villageName}</td>
                    <td className="wide-only"><a href={`tel:+91${farmer.phone}`} className="relative z-10 underline-offset-2 hover:underline">{farmer.phone}</a></td>
                    <td>
                      <span className="flex flex-wrap gap-1.5">
                        {farmer.readyJobs > 0 && <Badge tone="warn">{t("khata.toBill", { count: farmer.readyJobs })}</Badge>}
                        {farmer.overdueSince && <Badge tone="bad">{t("khata.overdue")} <Day day={farmer.overdueSince} /></Badge>}
                        {farmer.promisedOn && <Badge tone={farmer.promisedOn < today ? "bad" : "good"}>{t(farmer.promisedOn < today ? "khata.promise.missed" : "khata.promise.on")} <Day day={farmer.promisedOn} /></Badge>}
                      </span>
                    </td>
                    <td className="num end whitespace-nowrap font-semibold">
                      {Number(farmer.due) < 0 ? t("khata.advance", { amount: rupees(-Number(farmer.due)) }) : rupees(farmer.due)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}</Paged>
        )}
      </section>
      <RemindersButton />
    </div>
  );
}

/** Cash that operators took in the field and have not handed over. */
function Cash({ cash }: { cash: CashWithOperator[] }) {
  const { t } = useTranslation();
  const { busy, problem, run } = useKhataAction();
  return (
    <Section title={<>{t("khata.cash.title")} <span className="font-normal text-muted">{rupees(cash.reduce((sum, row) => sum + Number(row.amount), 0))}</span></>} note={t("khata.cash.help")}>
      <Paged rows={cash} size={3}>{(page) => (
        <ul className="divide-y divide-line border-y border-line">
          {page.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <span className="flex-1 basis-44">
                <strong className="font-semibold">{rupees(row.amount)}</strong> · {row.operator}
                <span className="block text-sm text-muted">{t("khata.cash.from", { name: row.farmerName })}, <When at={row.collectedAt} /></span>
              </span>
              <button type="button" className={`${ui.secondary} shrink-0 max-sm:px-3`} disabled={busy} onClick={() => void run(() => call(`/api/field-cash/${row.id}/hand-over`, { method: "POST" }))}>
                {t("khata.cash.received", { amount: rupees(row.amount) })}
              </button>
            </li>
          ))}
        </ul>
      )}</Paged>
      <Problem text={problem} />
    </Section>
  );
}
