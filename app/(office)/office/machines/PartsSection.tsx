"use client";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Field } from "@/components/Field";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { useAction } from "@/lib/use-action";
import { rupees } from "@/shared/money";
import type { MachineBoard, PartRow } from "@/shared/schemas/machines";
import { Problem } from "../khata/parts";

const KEY = "machines";

export function PartsSection({ board }: { board: MachineBoard }) {
  const { t } = useTranslation();
  const [adding, setAdding] = useState(false);
  const buy = board.parts.filter((part) => part.toBuy > 0);
  const text = [t("machines.buyTitle"), ...buy.map((part) => `${part.toBuy} x ${part.name} (${part.partNo})`)].join("\n");
  return (
    <>
      <section className={`${ui.card} p-4 sm:p-6`}>
        <h2 className="text-lg font-bold">{t("machines.buyTitle")}</h2>
        <p className="text-sm text-muted">{t("machines.buyHelp")}</p>
        {buy.length === 0 ? <p className="mt-2">{t("machines.nothingToBuy")}</p> : (
          <>
            <ul className="mt-2 divide-y divide-line">
              {buy.map((part) => (
                <li key={part.id} className="flex flex-wrap justify-between gap-3 py-2">
                  <span><strong>{part.toBuy} ×</strong> {part.name} <span className="text-sm text-muted">{part.partNo}</span></span>
                  <span className="font-semibold">{rupees(part.cost)}</span>
                </li>
              ))}
              <li className="flex justify-between gap-3 py-2 font-bold"><span>{t("machines.total")}</span><span>{rupees(board.buyTotal)}</span></li>
            </ul>
            <a className={`${ui.secondary} mt-2`} href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">{t("machines.sendList")}</a>
          </>
        )}
      </section>
      <section className={`${ui.card} p-4 sm:p-6`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold">{t("machines.parts")}</h2>
          <button type="button" className={ui.secondary} aria-expanded={adding} onClick={() => setAdding(!adding)}>{t("machines.newPart")}</button>
        </div>
        {adding && <NewPart types={board.types} close={() => setAdding(false)} />}
        <ul className="mt-2 divide-y divide-line">{board.parts.map((part) => <Part key={part.id} part={part} />)}</ul>
      </section>
    </>
  );
}

function Part({ part }: { part: PartRow }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<"" | "buy" | "count">("");
  const toggle = (which: "buy" | "count") => setOpen(open === which ? "" : which);
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span>
          <strong>{part.name}</strong>
          <span className="block text-sm text-muted">{part.partNo} · {part.type} · {rupees(part.unitCost)}</span>
        </span>
        <span className="flex flex-wrap items-center gap-2 text-sm">
          <span className={`rounded-full px-3 py-1 font-semibold ${part.low ? "bg-danger-50 text-danger" : "bg-brand-50 text-brand-700"}`}>{t(part.low ? "machines.low" : "machines.inStore", { count: part.onHand })}</span>
          <button type="button" className={ui.secondary} aria-expanded={open === "buy"} onClick={() => toggle("buy")}>{t("machines.bought")}</button>
          <button type="button" className={ui.secondary} aria-expanded={open === "count"} onClick={() => toggle("count")}>{t("machines.count")}</button>
        </span>
      </div>
      {open === "buy" && <BuyForm part={part} close={() => setOpen("")} />}
      {open === "count" && <CountForm part={part} close={() => setOpen("")} />}
    </li>
  );
}

function BuyForm({ part, close }: { part: PartRow; close: () => void }) {
  const { t } = useTranslation();
  const { busy, problem, run, errorOf } = useAction(KEY);
  const [key] = useState(() => crypto.randomUUID());
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(() => call(`/api/parts/${part.id}/buy`, { body: { quantity: form.get("quantity"), unitCost: form.get("unitCost"), key } }), close);
  };
  return (
    <form className="mt-3 grid gap-3 rounded-xl bg-brand-50 p-4 sm:grid-cols-2" onSubmit={submit} noValidate>
      <Field label={t("machines.quantity")} error={errorOf("quantity")}><input name="quantity" type="number" min={1} className={ui.input} defaultValue={part.toBuy || 1} /></Field>
      <Field label={t("machines.price")} error={errorOf("unitCost")}><input name="unitCost" inputMode="decimal" className={ui.input} defaultValue={Number(part.unitCost)} /></Field>
      <div className="sm:col-span-2">
        <Problem text={problem} />
        <button type="submit" className={`${ui.primary} mt-2`} disabled={busy}>{busy ? t("auth.wait") : t("machines.saveBought")}</button>
      </div>
    </form>
  );
}

function CountForm({ part, close }: { part: PartRow; close: () => void }) {
  const { t } = useTranslation();
  const { busy, problem, run, errorOf } = useAction(KEY);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const onHand = new FormData(event.currentTarget).get("onHand");
    void run(() => call(`/api/parts/${part.id}/count`, { body: { onHand } }), close);
  };
  return (
    <form className="mt-3 grid gap-3 rounded-xl bg-brand-50 p-4 sm:grid-cols-2" onSubmit={submit} noValidate>
      <Field label={t("machines.counted")} error={errorOf("onHand")}><input name="onHand" type="number" min={0} className={ui.input} defaultValue={part.onHand} /></Field>
      <div className="sm:col-span-2">
        <Problem text={problem} />
        <button type="submit" className={`${ui.primary} mt-2`} disabled={busy}>{busy ? t("auth.wait") : t("machines.saveCount")}</button>
      </div>
    </form>
  );
}

function NewPart({ types, close }: { types: MachineBoard["types"]; close: () => void }) {
  const { t } = useTranslation();
  const { busy, problem, run, errorOf } = useAction(KEY);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void run(() => call("/api/parts", { body: Object.fromEntries(new FormData(event.currentTarget)) }), close);
  };
  return (
    <form className="mt-3 grid gap-3 rounded-xl bg-brand-50 p-4 sm:grid-cols-2" onSubmit={submit} noValidate>
      <Field label={t("machines.partName")} error={errorOf("name")}><input name="name" className={ui.input} maxLength={80} /></Field>
      <Field label={t("machines.partNo")} error={errorOf("partNo")}><input name="partNo" className={ui.input} maxLength={40} /></Field>
      <Field label={t("machines.forMachine")}>
        <select name="machineTypeId" className={ui.input}>{types.map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}</select>
      </Field>
      <Field label={t("machines.warnAt")} error={errorOf("reorderLevel")}><input name="reorderLevel" type="number" min={0} className={ui.input} defaultValue={1} /></Field>
      <Field label={t("machines.price")} error={errorOf("unitCost")}><input name="unitCost" inputMode="decimal" className={ui.input} /></Field>
      <div className="sm:col-span-2">
        <Problem text={problem} />
        <button type="submit" className={`${ui.primary} mt-2`} disabled={busy}>{busy ? t("auth.wait") : t("machines.savePart")}</button>
      </div>
    </form>
  );
}
