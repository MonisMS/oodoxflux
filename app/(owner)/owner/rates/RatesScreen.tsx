"use client";
import * as Tabs from "@radix-ui/react-tabs";
import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Day, Problem, useErrorText } from "@/app/(office)/office/khata/parts";
import { Field } from "@/components/Field";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { useAction } from "@/lib/use-action";
import { rupees } from "@/shared/money";
import type { Price, RatesBoard } from "@/shared/schemas/rates";
import { LoansAndClaims } from "./LoansAndClaims";
import { PaySection } from "./PaySection";

const KEY = "rates";

export function RatesScreen() {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const board = useQuery({ queryKey: [KEY], queryFn: () => call<RatesBoard>("/api/rates") });
  return (
    <div className="grid grid-cols-1 gap-5">
      <header>
        <h1 className="text-2xl font-bold">{t("rates.title")}</h1>
        <p className="mt-1 text-muted">{t("rates.intro")}</p>
      </header>
      <Problem text={board.isError ? errorText(board.error) : undefined} />
      {board.isPending && <p>{t("jobs.loading")}</p>}
      <Tabs.Root defaultValue="prices" className="grid gap-4">
        <Tabs.List aria-label={t("rates.title")} className="segments sm:grid-cols-4!">
          {["prices","pay","loans","bigha"].map(key=><Tabs.Trigger className="px-2 py-2 text-sm" key={key} value={key}>{t("rates."+key)}{key==="loans" && " / "+t("rates.claims")}</Tabs.Trigger>)}
        </Tabs.List>
        <Tabs.Content value="prices">{board.data && <Prices board={board.data}/>}</Tabs.Content>
        <Tabs.Content value="pay"><PaySection/></Tabs.Content>
        <Tabs.Content value="loans" className="grid gap-4">{board.data && <LoansAndClaims board={board.data}/>}</Tabs.Content>
        <Tabs.Content value="bigha">{board.data && <Bigha board={board.data}/>}</Tabs.Content>
      </Tabs.Root>
    </div>
  );
}

function Prices({ board }: { board: RatesBoard }) {
  const { t, i18n } = useTranslation();
  const [changing, setChanging] = useState<number | null>(null);
  const [showOld, setShowOld] = useState(false);
  return (
    <section className={`${ui.card} p-4 sm:p-6`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">{t("rates.prices")}</h2>
        <button type="button" className={ui.secondary} aria-pressed={showOld} onClick={() => setShowOld(!showOld)}>{t(showOld ? "rates.hideOld" : "rates.showOld")}</button>
      </div>
      <ul className="mt-2 divide-y divide-line">
        {board.services.map((service) => (
          <li key={service.id} className="py-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-bold">{(i18n.language === "hi" && service.nameHi) || service.name}</h3>
              <button type="button" className={ui.secondary} aria-expanded={changing === service.id} onClick={() => setChanging(changing === service.id ? null : service.id)}>{t("rates.change")}</button>
            </div>
            <ul className="mt-1 grid gap-1">
              {board.prices.filter((price) => price.serviceId === service.id && (showOld || price.state !== "past")).map((price) => <PriceLine key={price.id} price={price} unit={service.unit} />)}
            </ul>
            {changing === service.id && <PriceForm board={board} serviceId={service.id} close={() => setChanging(null)} />}
          </li>
        ))}
      </ul>
    </section>
  );
}

function PriceLine({ price, unit }: { price: Price; unit: "hour" | "acre" | "day" }) {
  const { t } = useTranslation();
  const { busy, problem, run } = useAction(KEY);
  const stoppable = price.state === "now" && price.groupId !== null && price.to === null;
  return (
    <li className={price.state === "past" ? "text-muted" : ""}>
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3">
        <span>
          <strong>{rupees(price.rate)}</strong> {t(`rates.per.${unit}`)} · {price.group ?? t("rates.everyone")}
          <span className="block text-sm text-muted">
            {t(`rates.state.${price.state}`)} <Day day={price.from} />{price.to && <> – <Day day={price.to} /></>}
          </span>
        </span>
        {price.state === "planned" && <button type="button" className={ui.secondary} disabled={busy} onClick={() => void run(() => call(`/api/rates/${price.id}`, { method: "DELETE" }))}>{t("rates.remove")}</button>}
        {stoppable && <button type="button" className={ui.secondary} disabled={busy} onClick={() => void run(() => call(`/api/rates/${price.id}/stop`, { method: "POST" }))}>{t("rates.stop")}</button>}
      </div>
      <Problem text={problem} />
    </li>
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
    <form className="mt-3 grid gap-3 rounded-xl bg-brand-50 p-4 sm:grid-cols-3" onSubmit={submit} noValidate>
      <Field label={t("rates.who")}>
        <select name="groupId" className={ui.input}><option value="">{t("rates.everyone")}</option>{board.groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}</select>
      </Field>
      <Field label={t("rates.newPrice")} error={errorOf("rate")}><input name="rate" inputMode="decimal" className={ui.input} /></Field>
      <Field label={t("rates.from")} error={errorOf("from")}><input name="from" type="date" min={board.today} defaultValue={board.today} className={ui.input} /></Field>
      <div className="grid gap-2 sm:col-span-3">
        <p className="text-sm text-muted">{t("rates.oldKept")}</p>
        <Problem text={problem} />
        <div><button type="submit" className={ui.primary} disabled={busy}>{busy ? t("auth.wait") : t("rates.savePrice")}</button></div>
      </div>
    </form>
  );
}

function Bigha({ board }: { board: RatesBoard }) {
  const { t } = useTranslation();
  return (
    <section className={`${ui.card} p-4 sm:p-6`}>
      <h2 className="text-lg font-bold">{t("rates.bigha")}</h2>
      <p className="text-sm text-muted">{t("rates.bighaHelp")}</p>
      <div className="mt-3 grid gap-4 sm:grid-cols-3">{board.districts.map((district) => <BighaForm key={district.id} district={district} />)}</div>
    </section>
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
  return (
    <form className="grid content-start gap-2" onSubmit={submit} onChange={() => setSaved(false)} noValidate>
      <Field label={t("rates.bighaIn", { district: district.name })} error={errorOf("acres")}><input name="acres" inputMode="decimal" className={ui.input} defaultValue={district.acres} /></Field>
      {!errorOf("acres") && <Problem text={problem} />}
      <button type="submit" className={ui.secondary} disabled={busy}>{busy ? t("auth.wait") : t(saved ? "rates.saved" : "rates.save")}</button>
    </form>
  );
}
