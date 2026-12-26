"use client";
import * as Tabs from "@radix-ui/react-tabs";
import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Day, Problem, useErrorText } from "@/app/(office)/office/khata/parts";
import { Field } from "@/components/Field";
import { Badge, PageHeader, Section, Sheet, Paged } from "@/components/kit";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { useAction } from "@/lib/use-action";
import { rupees } from "@/shared/money";
import type { Price, RatesBoard } from "@/shared/schemas/rates";
import { AccountsSection } from "./AccountsSection";
import { LoansAndClaims } from "./LoansAndClaims";
import { PaySection } from "./PaySection";
import { rowButton } from "./row";

const KEY = "rates";

export function RatesScreen() {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const board = useQuery({ queryKey: [KEY], queryFn: () => call<RatesBoard>("/api/rates") });
  return (
    <div className="grid grid-cols-1 gap-5">
      <PageHeader title={t("rates.title")} note={t("rates.intro")} />
      <Problem text={board.isError ? errorText(board.error) : undefined} />
      {board.isPending && <p className="text-muted">{t("jobs.loading")}</p>}
      <Tabs.Root defaultValue="prices" className="grid gap-6">
        <Tabs.List aria-label={t("rates.title")} className="tabs">
          {["prices","pay","accounts","loans","bigha"].map(key=><Tabs.Trigger className="data-[state=active]:border-brand-600! data-[state=active]:font-semibold! data-[state=active]:text-ink!" key={key} value={key}>{t("rates."+key)}{key==="loans" && " / "+t("rates.claims")}</Tabs.Trigger>)}
        </Tabs.List>
        <Tabs.Content value="prices">{board.data && <Prices board={board.data}/>}</Tabs.Content>
        <Tabs.Content value="pay"><PaySection/></Tabs.Content>
        <Tabs.Content value="accounts"><AccountsSection/></Tabs.Content>
        <Tabs.Content value="loans" className="grid gap-10 data-[state=inactive]:hidden">{board.data && <LoansAndClaims board={board.data}/>}</Tabs.Content>
        <Tabs.Content value="bigha">{board.data && <Bigha board={board.data}/>}</Tabs.Content>
      </Tabs.Root>
    </div>
  );
}

function Prices({ board }: { board: RatesBoard }) {
  const { t, i18n } = useTranslation();
  const [changing, setChanging] = useState<number | null>(null);
  const [showOld, setShowOld] = useState(false);
  const nameOf = (service: RatesBoard["services"][number]) => (i18n.language === "hi" && service.nameHi) || service.name;
  const chosen = board.services.find((service) => service.id === changing);
  const lines = board.services.flatMap((service): { service: RatesBoard["services"][number]; price: Price | null; first: boolean }[] => {
    const prices = board.prices.filter((price) => price.serviceId === service.id && (showOld || price.state !== "past"));
    return prices.length === 0 ? [{ service, price: null, first: true }] : prices.map((price, index) => ({ service, price, first: index === 0 }));
  });
  return (
    <Section
      title={t("rates.prices")}
      actions={<button type="button" className={ui.secondary} aria-pressed={showOld} onClick={() => setShowOld(!showOld)}>{t(showOld ? "rates.hideOld" : "rates.showOld")}</button>}
    >
      <Paged key={String(showOld)} rows={lines}>{(page) => (
        <table className="data">
          <thead>
            <tr>
              <th>{t("home.work")}</th>
              <th>{t("rates.who")}</th>
              <th>{t("bill.date")}</th>
              <th className="num">{t("rates.price")}</th>
              <th><span className="sr-only">{t("replan.action")}</span></th>
            </tr>
          </thead>
          <tbody>
            {page.map(({ service, price, first }, index) => {
              const change = <button type="button" className={rowButton} aria-haspopup="dialog" aria-expanded={changing === service.id} onClick={() => setChanging(service.id)}>{t("rates.change")}</button>;
              if (!price) return <tr key={service.id}><td className="font-medium">{nameOf(service)}</td><td /><td /><td /><td className="num">{change}</td></tr>;
              // On a computer the name stands once, on the first of its prices.
              return <PriceLine key={price.id} price={price} unit={service.unit} name={<span className={first || index === 0 ? "" : "md:sr-only"}>{nameOf(service)}</span>} change={first && change} />;
            })}
          </tbody>
        </table>
      )}</Paged>
      <Sheet title={t("rates.change")} note={chosen && nameOf(chosen)} open={chosen !== undefined} onClose={() => setChanging(null)}>
        {chosen && <PriceForm board={board} serviceId={chosen.id} close={() => setChanging(null)} />}
      </Sheet>
    </Section>
  );
}

function PriceLine({ price, unit, name, change }: { price: Price; unit: "hour" | "acre" | "day"; name: ReactNode; change: ReactNode }) {
  const { t } = useTranslation();
  const { busy, problem, run } = useAction(KEY);
  const stoppable = price.state === "now" && price.groupId !== null && price.to === null;
  const dates = <>{t(`rates.state.${price.state}`)} <Day day={price.from} />{price.to && <> – <Day day={price.to} /></>}</>;
  return (
    <tr className={price.state === "past" ? "text-muted" : ""}>
      <td className="font-medium">{name}</td>
      <td>{price.group ?? t("rates.everyone")}</td>
      <td>{price.state === "planned" ? <Badge tone="info"><span>{dates}</span></Badge> : dates}</td>
      <td className="num end"><span className="font-semibold">{rupees(price.rate)}</span> <span className="text-sm text-muted">{t(`rates.per.${unit}`)}</span></td>
      <td className="num">
        {price.state === "planned" && <button type="button" className={rowButton} disabled={busy} onClick={() => void run(() => call(`/api/rates/${price.id}`, { method: "DELETE" }))}>{t("rates.remove")}</button>}
        {stoppable && <button type="button" className={rowButton} disabled={busy} onClick={() => void run(() => call(`/api/rates/${price.id}/stop`, { method: "POST" }))}>{t("rates.stop")}</button>}
        {change}
        <Problem text={problem} />
      </td>
    </tr>
  );
}

function PriceForm({ board, serviceId, close }: { board: RatesBoard; serviceId: number; close: () => void }) {
  const { t } = useTranslation();
  const { busy, problem, run, errorOf } = useAction(KEY);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void run(() => call("/api/rates", { body: { serviceId, ...Object.fromEntries(new FormData(event.currentTarget)) } }), close);
  };
  return (
    <form className="grid gap-4" onSubmit={submit} noValidate>
      <Field label={t("rates.who")}>
        <select name="groupId" className={ui.input}><option value="">{t("rates.everyone")}</option>{board.groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}</select>
      </Field>
      <Field label={t("rates.newPrice")} error={errorOf("rate")}><input autoComplete="off" name="rate" inputMode="decimal" className={ui.input} /></Field>
      <Field label={t("rates.from")} error={errorOf("from")}><input name="from" type="date" min={board.today} defaultValue={board.today} className={ui.input} /></Field>
      <p className="text-sm text-muted">{t("rates.oldKept")}</p>
      <Problem text={problem} />
      <button type="submit" className={`${ui.primary} justify-self-start`} disabled={busy}>{busy ? t("auth.wait") : t("rates.savePrice")}</button>
    </form>
  );
}

function Bigha({ board }: { board: RatesBoard }) {
  const { t } = useTranslation();
  return (
    <Section title={t("rates.bigha")} note={t("rates.bighaHelp")} className="max-w-xl">
      <div className="divide-y divide-line border-y border-line">{board.districts.map((district) => <BighaForm key={district.id} district={district} />)}</div>
    </Section>
  );
}

function BighaForm({ district }: { district: RatesBoard["districts"][number] }) {
  const { t } = useTranslation();
  const { busy, problem, run, errorOf } = useAction(KEY);
  const [saved, setSaved] = useState(false);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const acres = new FormData(event.currentTarget).get("acres");
    void run(() => call(`/api/districts/${district.id}`, { method: "PUT", body: { acres } }), () => setSaved(true));
  };
  const id = `bigha-${district.id}`;
  return (
    <form className="grid gap-1.5 py-3" onSubmit={submit} onChange={() => setSaved(false)} noValidate>
      <div className="flex items-center gap-2">
        <label htmlFor={id} className="flex-1 font-medium">{t("rates.bighaIn", { district: district.name })}</label>
        <input autoComplete="off" id={id} name="acres" inputMode="decimal" className={`${ui.input} w-24!`} defaultValue={district.acres} aria-describedby={errorOf("acres") && `${id}-error`} />
        <button type="submit" className={ui.secondary} disabled={busy}>{busy ? t("auth.wait") : t(saved ? "rates.saved" : "rates.save")}</button>
      </div>
      {errorOf("acres") ? <p id={`${id}-error`} className="text-sm text-danger">{errorOf("acres")}</p> : <Problem text={problem} />}
    </form>
  );
}
