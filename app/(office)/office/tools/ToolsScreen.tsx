"use client";
import { Warehouse, ClockAlert, Tractor } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Field } from "@/components/Field";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { useAction } from "@/lib/use-action";
import { rupees } from "@/shared/money";
import { PAYMENT_METHODS } from "@/shared/schemas/billing";
import { TOOL_KINDS, type Settlement, type StoreTool, type ToolBoard, type ToolKind, type ToolOut, type ToolWaiting } from "@/shared/schemas/tools";
import { Day, Problem, useErrorText } from "../khata/parts";

function PayFields({ label, method, setMethod, error }: { label: string; method: string; setMethod: (method: string) => void; error?: string }) {
  const { t } = useTranslation();
  return (
    <>
      <Field label={label}>
        <select name="method" className={ui.input} value={method} onChange={(event) => setMethod(event.target.value)}>
          {PAYMENT_METHODS.map((name) => <option key={name} value={name}>{t(`khata.method.${name}`)}</option>)}
        </select>
      </Field>
      {method === "upi" && (
        <Field label={t("khata.pay.upi")} error={error}>
          <input name="reference" className={ui.input} maxLength={40} autoComplete="off" aria-invalid={Boolean(error)} />
        </Field>
      )}
    </>
  );
}

export function ToolsScreen({ today }: { today: string }) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const board = useQuery({ queryKey: ["tools"], queryFn: () => call<ToolBoard>("/api/tools"), refetchInterval: 30_000 });
  const [settled, setSettled] = useState<{ name: string; result: Settlement } | null>(null);
  const data = board.data;
  return (
    <div className="grid gap-5">
      <header>
        <h1 className="text-2xl font-bold">{t("tools.title")}</h1>
        <p className="mt-1 text-muted">{t("tools.intro")}</p>
      </header>
      <Problem text={board.isError ? errorText(board.error) : undefined} />
      {board.isPending && <p>{t("jobs.loading")}</p>}
      {settled && <Receipt {...settled} close={() => setSettled(null)} />}
      {data && (
        <>
          <Counts board={data} />
          <details className={`${ui.card} p-4`}>
            <summary className="cursor-pointer font-semibold">{t("tools.stockList")} ({data.store.length})</summary>
            <ul className="mt-3 grid gap-2 sm:grid-cols-2">
              {data.store.map((tool) => (
                <li key={tool.id}>
                  <strong>{tool.code}</strong> · {t(`tools.kind.${tool.kind}`)} · {t(`tools.condition.${tool.condition}`)}
                </li>
              ))}
            </ul>
          </details>
          <OutList out={data.out} onSettled={(name, result) => setSettled({ name, result })} />
          <WaitingList board={data} today={today} />
          <Unbilled rows={data.unbilled} />
          <Damaged store={data.store} />
        </>
      )}
    </div>
  );
}

function Counts({ board }: { board: ToolBoard }) {
  const { t } = useTranslation();
  const late = board.out.filter((row) => row.lateDays > 0).length;
  const usable = (kind: ToolKind) => board.store.filter((tool) => tool.kind === kind && tool.condition !== "damaged").length;
  const cards = [...TOOL_KINDS.map((kind) => [t("tools.inStore", { tool: t(`tools.kind.${kind}`) }), usable(kind)] as const), [t("tools.withFarmers"), board.out.length] as const, [t("tools.late"), late] as const];
  return (
    <dl className="tool-counts grid grid-cols-2 gap-3 sm:grid-cols-4">
      {cards.map(([label, count],index) => (
        <div key={label} className={`${ui.card} p-4`}>
          <dt className="grid gap-2 text-sm">{index===cards.length-1?<ClockAlert/>:index===cards.length-2?<Tractor/>:<Warehouse/>}{label}</dt>
          <dd className="text-2xl font-bold">{count}</dd>
        </div>
      ))}
    </dl>
  );
}

const useVillage = () => {
  const { i18n } = useTranslation();
  return (row: { villageName: string; villageNameHi: string | null }) => (i18n.language === "hi" && row.villageNameHi) || row.villageName;
};

function OutList({ out, onSettled }: { out: ToolOut[]; onSettled: (name: string, result: Settlement) => void }) {
  const { t } = useTranslation();
  const village = useVillage();
  const [open, setOpen] = useState<number | null>(null);
  return (
    <section className={`${ui.card} p-4 sm:p-6`}>
      <h2 className="text-lg font-bold">{t("tools.outTitle")}</h2>
      {out.length === 0 && <p className="mt-2">{t("tools.nobodyHas")}</p>}
      <ul className="mt-2 divide-y divide-line">
        {out.map((row) => (
          <li key={row.id} className="py-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>
                <strong>{row.code}</strong> · {row.farmerName}
                <span className="block text-sm text-muted">{village(row)}, <a className="underline" href={`tel:${row.phone}`}>{row.phone}</a></span>
              </span>
              <span className="flex flex-wrap items-center gap-3 text-sm">
                {row.lateDays > 0
                  ? <span className="rounded-full bg-danger-50 px-3 py-1 font-semibold text-danger">{t("tools.lateBy", { count: row.lateDays })}, {rupees(row.lateFee)}</span>
                  : <span className="text-muted">{t("tools.due")} <Day day={row.dueOn} /></span>}
                <button type="button" className={ui.secondary} aria-expanded={open === row.id} onClick={() => setOpen(open === row.id ? null : row.id)}>{t("tools.takeBack")}</button>
              </span>
            </div>
            {open === row.id && <ReturnForm row={row} done={(result) => { setOpen(null); onSettled(`${row.code}, ${row.farmerName}`, result); }} />}
          </li>
        ))}
      </ul>
    </section>
  );
}

function ReturnForm({ row, done }: { row: ToolOut; done: (result: Settlement) => void }) {
  const { t } = useTranslation();
  const { busy, problem, run, errorOf } = useAction("tools");
  const [condition, setCondition] = useState<string>(row.conditionOut);
  const [damage, setDamage] = useState("");
  const [method, setMethod] = useState("cash");
  const refund = Math.max(Number(row.deposit) - (Number(damage) || 0), 0);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim() || undefined;
    void run(() => call<Settlement>(`/api/tool-checkouts/${row.id}/return`, { body: { condition, damageCharge: damage || 0, damageNote: text("damageNote"), method, reference: text("reference") } }), done);
  };
  return (
    <form className="mt-3 grid gap-3 rounded-xl bg-brand-50 p-4 sm:grid-cols-2" onSubmit={submit} noValidate>
      <p className="sm:col-span-2">{t("tools.conditionOut")} · {t(`tools.condition.${row.conditionOut}`)}</p>
      <Field label={t("tools.conditionNow")} error={errorOf("condition")}>
        <select className={ui.input} value={condition} onChange={(event) => { setCondition(event.target.value); if (event.target.value === "good") setDamage(""); }}>
          {["good", "worn", "damaged", "lost"].map((name) => <option key={name} value={name}>{t(`tools.condition.${name}`)}</option>)}
        </select>
      </Field>
      {condition !== "good" && (
        <>
          <Field label={t("tools.damage")} error={errorOf("damageCharge")}>
            <input inputMode="decimal" className={ui.input} value={damage} aria-invalid={Boolean(errorOf("damageCharge"))} onChange={(event) => setDamage(event.target.value)} />
          </Field>
          <Field label={t("tools.damageNote")} error={errorOf("damageNote")}>
            <input name="damageNote" className={ui.input} maxLength={200} aria-invalid={Boolean(errorOf("damageNote"))} />
          </Field>
        </>
      )}
      {refund > 0 && <PayFields label={t("tools.refundHow")} method={method} setMethod={setMethod} error={errorOf("reference")} />}
      <Lines rows={[[t("tools.rentLine", { count: row.rentDays }), row.rent], ...(row.lateDays > 0 ? [[t("tools.lateLine", { count: row.lateDays }), row.lateFee] as [string, string]] : []), [t("tools.refund"), refund]]} />
      <div className="sm:col-span-2">
        <Problem text={problem} />
        <button type="submit" className={`${ui.primary} mt-2`} disabled={busy}>{busy ? t("auth.wait") : t("tools.saveReturn")}</button>
      </div>
    </form>
  );
}

const Lines = ({ rows }: { rows: [string, string | number][] }) => (
  <dl className="grid gap-1 text-sm sm:col-span-2">
    {rows.map(([label, amount]) => (
      <div key={label} className="flex justify-between gap-4"><dt>{label}</dt><dd className="font-semibold">{rupees(amount)}</dd></div>
    ))}
  </dl>
);

function Receipt({ name, result, close }: { name: string; result: Settlement; close: () => void }) {
  const { t } = useTranslation();
  return (
    <section role="status" className={`${ui.card} grid gap-3 p-4 sm:p-6`}>
      <h2 className="text-lg font-bold">{t("tools.isBack", { name })}</h2>
      <Lines rows={[
        [t("tools.rentLine", { count: result.rentDays }), result.rent],
        ...(result.lateDays > 0 ? [[t("tools.lateLine", { count: result.lateDays }), result.lateFee] as [string, string]] : []),
        ...(Number(result.damage) > 0 ? [[t("tools.damage"), result.damage] as [string, string]] : []),
        [t("tools.refund"), result.refund],
        [t("tools.onBill"), result.billed],
      ]} />
      <button type="button" className={`${ui.secondary} justify-self-start`} onClick={close}>{t("tools.close")}</button>
    </section>
  );
}

function WaitingList({ board, today }: { board: ToolBoard; today: string }) {
  const { t } = useTranslation();
  const village = useVillage();
  const [open, setOpen] = useState<number | null>(null);
  return (
    <section className={`${ui.card} p-4 sm:p-6`}>
      <h2 className="text-lg font-bold">{t("tools.waitingTitle")}</h2>
      <p className="text-sm text-muted">{t("tools.waitingHelp")}</p>
      <AddFarmer serviceId={board.serviceId} today={today} />
      {TOOL_KINDS.map((kind) => {
        const list = board.waiting.filter((row) => row.kind === kind);
        return (
          <div key={kind} className="mt-4">
            <h3 className="font-semibold">{t(`tools.kind.${kind}`)} ({list.length})</h3>
            {list.length === 0 && <p className="text-sm text-muted">{t("tools.nobodyWaits")}</p>}
            <ol className="divide-y divide-line">
              {list.map((row) => (
                <li key={row.bookingId} className="py-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span>
                      <strong>{row.position}. {row.farmerName}</strong>
                      <span className="block text-sm text-muted">{village(row)}, {row.phone} · <Day day={row.preferredDate} /> · {t("tools.days", { count: row.days })}</span>
                      {row.movedUp && <span className="block text-sm text-gold-700">{t("tools.movedUp", { reason: row.movedUp })}</span>}
                    </span>
                    {row.ready
                      ? <button type="button" className={ui.secondary} aria-expanded={open === row.bookingId} onClick={() => setOpen(open === row.bookingId ? null : row.bookingId)}>{t("tools.handOut")}</button>
                      : <span className="text-sm text-muted">{t("tools.waits")}</span>}
                  </div>
                  {open === row.bookingId && row.ready && <HandOutForm row={row} store={board.store} deposit={board.deposit} done={() => setOpen(null)} />}
                </li>
              ))}
            </ol>
          </div>
        );
      })}
    </section>
  );
}

function HandOutForm({ row, store, deposit, done }: { row: ToolWaiting; store: StoreTool[]; deposit: string; done: () => void }) {
  const { t } = useTranslation();
  const available = store.filter((tool) => tool.kind === row.kind && tool.condition !== "damaged");
  const [toolId, setToolId] = useState(available[0]?.id);
  const selected = available.find((tool) => tool.id === toolId);
  const { busy, problem, run, errorOf } = useAction("tools");
  const [method, setMethod] = useState("cash");
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (!selected) return;
    void run(() => call("/api/tools", { body: {
      bookingId: row.bookingId, toolId: selected.id, condition: form.get("condition"),
      days: form.get("days"), method, reference: form.get("reference") ?? undefined,
    } }), done);
  };
  return (
    <form className="mt-3 grid gap-3 rounded-xl bg-brand-50 p-4 sm:grid-cols-2" onSubmit={submit} noValidate>
      <Field label={t("tools.which")} error={errorOf("toolId")}>
        <select name="toolId" className={ui.input} value={selected?.id ?? ""} onChange={(event) => setToolId(Number(event.target.value))}>
          {!selected && <option value="">{t("tools.which")}</option>}
          {available.map((tool) => <option key={tool.id} value={tool.id}>{tool.code}, {t(`tools.condition.${tool.condition}`)}</option>)}
        </select>
      </Field>
      <Field label={t("tools.conditionNow")}>
        <select key={selected?.id} name="condition" className={ui.input} defaultValue={selected?.condition}>
          <option value="good">{t("tools.condition.good")}</option>
          <option value="worn">{t("tools.condition.worn")}</option>
        </select>
      </Field>
      <Field label={t("tools.howLong")} error={errorOf("days")}>
        <input name="days" type="number" min={1} max={30} defaultValue={row.days} className={ui.input} aria-invalid={Boolean(errorOf("days"))} />
      </Field>
      <PayFields label={t("tools.depositHow", { amount: rupees(deposit) })} method={method} setMethod={setMethod} error={errorOf("reference")} />
      <div className="sm:col-span-2">
        <Problem text={problem} />
        <button type="submit" className={`${ui.primary} mt-2`} disabled={busy || !selected}>{busy ? t("auth.wait") : t("tools.saveOut")}</button>
      </div>
    </form>
  );
}

function AddFarmer({ serviceId, today }: { serviceId: number; today: string }) {
  const { t } = useTranslation();
  const { busy, problem, run, errorOf } = useAction("tools");
  const [message, setMessage] = useState<"" | "unknown" | "added">("");
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    setMessage("");
    void run(async () => {
      const { farmer } = await call<{ farmer: { id: number } | null }>(`/api/farmers/lookup?phone=${encodeURIComponent(String(form.get("phone")))}`);
      if (!farmer) return setMessage("unknown");
      await call("/api/bookings", { body: { farmerId: farmer.id, serviceId, toolKind: form.get("toolKind"), estimatedQuantity: form.get("days"), preferredDate: form.get("date") } });
      element.reset();
      setMessage("added");
    });
  };
  const dateError = errorOf("preferredDate");
  const localizedDateError =
    dateError === "Choose today or a later day"
      ? t("api.PAST_DATE")
      : dateError === "No price for this date"
        ? t("api.NO_RATE")
        : dateError === "Choose a date inside a season"
          ? t("api.NO_SEASON")
          : dateError === "Enter the date the farmer wants"
            ? t("rates.errors.day")
            : dateError;
  return (
    <form className="mt-3 grid gap-3 rounded-xl border border-line p-4 sm:grid-cols-4" onSubmit={submit} noValidate>
      <Field label={t("auth.phone")} error={errorOf("phone") && t("errors.phone")}>
        <input name="phone" type="tel" inputMode="numeric" className={ui.input} autoComplete="off" />
      </Field>
      <Field label={t("tools.which")}>
        <select name="toolKind" className={ui.input}>{TOOL_KINDS.map((kind) => <option key={kind} value={kind}>{t(`tools.kind.${kind}`)}</option>)}</select>
      </Field>
      <Field label={t("tools.howLong")} error={errorOf("estimatedQuantity") && t("tools.errors.days")}>
        <input name="days" type="number" min={1} max={30} step={1} defaultValue={2} className={ui.input} />
      </Field>
      <Field label={t("tools.fromDay")} error={localizedDateError}>
        <input name="date" type="date" min={today} defaultValue={today} className={ui.input} />
      </Field>
      <div className="grid gap-2 sm:col-span-4">
        <Problem text={problem} />
        <p role="status" className="text-sm empty:hidden">
          {message === "added" && t("tools.added")}
          {message === "unknown" && <>{t("tools.unknown")} <Link className="font-semibold underline" href="/office/farmers">{t("menu.farmers")}</Link></>}
        </p>
        <button type="submit" className={`${ui.secondary} justify-self-start`} disabled={busy}>{busy ? t("auth.wait") : t("tools.add")}</button>
      </div>
    </form>
  );
}

function Unbilled({ rows }: { rows: ToolBoard["unbilled"] }) {
  const { t } = useTranslation();
  const { busy, problem, run } = useAction("tools");
  if (rows.length === 0) return null;
  return (
    <section className={`${ui.card} p-4 sm:p-6`}>
      <h2 className="text-lg font-bold">{t("tools.unbilled")}</h2>
      <ul className="mt-2 divide-y divide-line">
        {rows.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <span><strong>{row.code}</strong> · {row.farmerName}</span>
            <button type="button" className={ui.secondary} disabled={busy} onClick={() => void run(() => call(`/api/tool-checkouts/${row.id}/bill`, { method: "POST" }))}>{t("tools.makeBill")}</button>
          </li>
        ))}
      </ul>
      <Problem text={problem} />
    </section>
  );
}

function Damaged({ store }: { store: StoreTool[] }) {
  const { t } = useTranslation();
  const { busy, problem, run } = useAction("tools");
  const damaged = store.filter((tool) => tool.condition === "damaged");
  if (damaged.length === 0) return null;
  return (
    <section className={`${ui.card} p-4 sm:p-6`}>
      <h2 className="text-lg font-bold">{t("tools.toRepair")}</h2>
      <ul className="mt-2 divide-y divide-line">
        {damaged.map((tool) => (
          <li key={tool.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <span><strong>{tool.code}</strong> · {t(`tools.kind.${tool.kind}`)}</span>
            <button type="button" className={ui.secondary} disabled={busy} onClick={() => void run(() => call(`/api/tools/${tool.id}/repaired`, { method: "POST" }))}>{t("tools.repaired")}</button>
          </li>
        ))}
      </ul>
      <Problem text={problem} />
    </section>
  );
}
