"use client";
import { Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Field } from "@/components/Field";
import { Badge, Section, Sheet, Paged } from "@/components/kit";
import { call } from "@/lib/api-client";
import { machineType } from "@/lib/machine-text";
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
    <div className="grid items-start gap-x-10 gap-y-8 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <Section className="xl:col-start-2" title={t("machines.buyTitle")} note={t("machines.buyHelp")}>
        {buy.length === 0 ? <p className="border-y border-line py-4 text-muted">{t("machines.nothingToBuy")}</p> : (
          <>
            <Paged rows={buy}>{(page) => (
              <ul className="divide-y divide-line border-y border-line">
                {page.map((part) => (
                  <li key={part.id} className="flex justify-between gap-3 py-2.5">
                    <span><span className="font-semibold">{part.toBuy} ×</span> {part.name}<span className="block text-sm text-muted">{part.partNo}</span></span>
                    <span className="shrink-0">{rupees(part.cost)}</span>
                  </li>
                ))}
              </ul>
            )}</Paged>
            <p className="flex justify-between gap-3 border-b border-line py-2.5 font-semibold"><span>{t("machines.total")}</span><span>{rupees(board.buyTotal)}</span></p>
            <a className={`${ui.secondary} mt-4`} href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">{t("machines.sendList")}</a>
          </>
        )}
      </Section>
      <Section
        className="xl:col-start-1 xl:row-start-1"
        title={t("machines.parts")}
        actions={<button type="button" className={`${ui.ghost}`} aria-haspopup="dialog" onClick={() => setAdding(true)}><Plus size={16} aria-hidden /> {t("machines.newPart")}</button>}
      >
        <Paged rows={board.parts}>{(page) => (
          <table className="data">
            <thead>
              <tr>
                <th>{t("machines.partName")}</th>
                <th className="num">{t("machines.priceShort")}</th>
                <th className="num">{t("machines.stock")}</th>
                <th><span className="sr-only">{t("replan.action")}</span></th>
              </tr>
            </thead>
            <tbody>{page.map((part) => <Part key={part.id} part={part} />)}</tbody>
          </table>
        )}</Paged>
        <Sheet title={t("machines.newPart")} open={adding} onClose={() => setAdding(false)}>
          <NewPart types={board.types} close={() => setAdding(false)} />
        </Sheet>
      </Section>
    </div>
  );
}

function Part({ part }: { part: PartRow }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<"" | "buy" | "count">("");
  return (
    <tr>
      <td>
        <span className="font-medium">{part.name}</span>
        <span className="block text-sm text-muted">{part.partNo} · {machineType(t, part.type)}</span>
      </td>
      <td className="num whitespace-nowrap" data-label={t("machines.priceShort")}>{rupees(part.unitCost)}</td>
      <td className="num end whitespace-nowrap">
        {part.low ? <Badge tone="bad">{t("machines.low", { count: part.onHand })}</Badge> : <><span className="max-md:hidden">{part.onHand}</span><span className="text-sm text-muted md:hidden">{t("machines.inStore", { count: part.onHand })}</span></>}
      </td>
      <td className="num">
        <span className="inline-flex gap-1.5 max-md:mt-1.5">
          <button type="button" className={ui.ghost} aria-haspopup="dialog" onClick={() => setOpen("buy")}>{t("machines.bought")}</button>
          <button type="button" className={ui.ghost} aria-haspopup="dialog" onClick={() => setOpen("count")}>{t("machines.count")}</button>
        </span>
        <Sheet title={`${t(open === "count" ? "machines.count" : "machines.bought")}: ${part.name}`} note={`${part.partNo} · ${machineType(t, part.type)}`} open={open !== ""} onClose={() => setOpen("")}>
          {open === "buy" && <BuyForm part={part} close={() => setOpen("")} />}
          {open === "count" && <CountForm part={part} close={() => setOpen("")} />}
        </Sheet>
      </td>
    </tr>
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
    <form className="grid gap-4" onSubmit={submit} noValidate>
      <Field label={t("machines.quantity")} error={errorOf("quantity")}><input autoComplete="off" name="quantity" type="number" min={1} className={ui.input} defaultValue={part.toBuy || 1} /></Field>
      <Field label={t("machines.price")} error={errorOf("unitCost")}><input autoComplete="off" name="unitCost" inputMode="decimal" className={ui.input} defaultValue={Number(part.unitCost)} /></Field>
      <Problem text={problem} />
      <button type="submit" className={`${ui.primary} justify-self-start`} disabled={busy}>{busy ? t("auth.wait") : t("machines.saveBought")}</button>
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
    <form className="grid gap-4" onSubmit={submit} noValidate>
      <Field label={t("machines.counted")} error={errorOf("onHand")}><input autoComplete="off" name="onHand" type="number" min={0} className={ui.input} defaultValue={part.onHand} /></Field>
      <Problem text={problem} />
      <button type="submit" className={`${ui.primary} justify-self-start`} disabled={busy}>{busy ? t("auth.wait") : t("machines.saveCount")}</button>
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
    <form className="grid gap-4" onSubmit={submit} noValidate>
      <Field label={t("machines.partName")} error={errorOf("name")}><input autoComplete="off" name="name" className={ui.input} maxLength={80} /></Field>
      <Field label={t("machines.partNo")} error={errorOf("partNo")}><input autoComplete="off" name="partNo" className={ui.input} maxLength={40} /></Field>
      <Field label={t("machines.forMachine")}>
        <select name="machineTypeId" className={ui.input}>{types.map((type) => <option key={type.id} value={type.id}>{machineType(t, type.name)}</option>)}</select>
      </Field>
      <Field label={t("machines.warnAt")} error={errorOf("reorderLevel")}><input autoComplete="off" name="reorderLevel" type="number" min={0} className={ui.input} defaultValue={1} /></Field>
      <Field label={t("machines.price")} error={errorOf("unitCost")}><input autoComplete="off" name="unitCost" inputMode="decimal" className={ui.input} /></Field>
      <Problem text={problem} />
      <button type="submit" className={`${ui.primary} justify-self-start`} disabled={busy}>{busy ? t("auth.wait") : t("machines.savePart")}</button>
    </form>
  );
}
