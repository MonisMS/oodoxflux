"use client";
import { Wrench, Gauge } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Field } from "@/components/Field";
import { When } from "@/components/When";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { useAction } from "@/lib/use-action";
import { indiaDay, indiaHour } from "@/shared/dates";
import type { MachineBoard, MachineRow, PartRow } from "@/shared/schemas/machines";
import { Problem, useErrorText } from "../khata/parts";
import { PartsSection } from "./PartsSection";

/** Hours left, counting jobs already booked, when it is time to plan the service. */
const SOON = 25;
const KEY = "machines";

/** What a date and time input needs, on an India clock. */
const inputTime = (at: number) => {
  const hour = indiaHour(at);
  return `${indiaDay(at)}T${String(Math.floor(hour)).padStart(2, "0")}:${String(Math.floor((hour % 1) * 60)).padStart(2, "0")}`;
};
const fromInput = (value: FormDataEntryValue | null) => (value ? `${value}:00+05:30` : "");

export function MachinesScreen() {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const board = useQuery({ queryKey: [KEY], queryFn: () => call<MachineBoard>("/api/machines") });
  const data = board.data;
  const broken = data?.machines.filter((machine) => machine.status === "under_repair") ?? [];
  const engines = data?.machines.filter((machine) => machine.interval !== null) ?? [];
  const others = data?.machines.filter((machine) => machine.interval === null) ?? [];
  return (
    <div className="grid gap-5">
      <header>
        <h1 className="text-2xl font-bold">{t("machines.title")}</h1>
        <p className="mt-1 text-muted">{t("machines.intro")}</p>
      </header>
      <Problem text={board.isError ? errorText(board.error) : undefined} />
      {board.isPending && <p>{t("jobs.loading")}</p>}
      {data && (
        <>
          {broken.length > 0 && (
            <section className={`${ui.card} p-4 sm:p-6`}>
              <h2 className="flex items-center gap-2 text-lg font-bold text-danger!"><Wrench size={19}/>{t("machines.broken")} · {broken.length}</h2>
              <ul className="mt-2 divide-y divide-line">{broken.map((machine) => <Broken key={machine.id} machine={machine} parts={data.parts} />)}</ul>
            </section>
          )}
          <section className={`${ui.card} p-4 sm:p-6`}>
            <h2 className="flex items-center gap-2 text-lg font-bold"><Gauge/>{t("machines.service")}</h2>
            <p className="text-sm text-muted">{t("machines.serviceHelp")}</p>
            <ul className="mt-2 divide-y divide-line">{engines.map((machine) => <Engine key={machine.id} machine={machine} parts={data.parts} />)}</ul>
            <p className="mt-3 text-sm text-muted">{t("machines.noEngine")} {others.map((machine) => machine.code).join(", ")}</p>
          </section>
          <PartsSection board={data} />
        </>
      )}
    </div>
  );
}

type UsedPartRow = { id: string; partId: string; quantity: string };

/** Parts used, and what the mechanic was paid. */
function usePartsUsed(parts: PartRow[], typeId: number) {
  const nextId = useRef(0);
  const [used, setUsed] = useState<UsedPartRow[]>([]);
  const [submittedIds, setSubmittedIds] = useState<string[]>([]);
  const [editedIds, setEditedIds] = useState<Set<string>>(() => new Set());
  const inStore = [...parts].filter((part) => part.onHand > 0).sort((a, b) => Number(b.typeId === typeId) - Number(a.typeId === typeId));
  const add = () => {
    nextId.current += 1;
    setUsed((prev) => [...prev, { id: String(nextId.current), partId: "", quantity: "1" }]);
  };
  const change = (id: string, more: Partial<Omit<UsedPartRow, "id">>) => {
    setUsed((prev) => prev.map((row) => (row.id === id ? { ...row, ...more } : row)));
    setEditedIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  };
  const remove = (id: string) => {
    setUsed((prev) => prev.filter((row) => row.id !== id));
    setEditedIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };
  const body = () => {
    const sent = used.filter((row) => row.partId);
    setSubmittedIds(sent.map((row) => row.id));
    setEditedIds(new Set());
    return sent.map((row) => ({ partId: row.partId, quantity: row.quantity }));
  };
  return { used, submittedIds, editedIds, inStore, add, change, remove, body };
}

function WorkFields({ list, errorOf }: { list: ReturnType<typeof usePartsUsed>; errorOf: (name: string) => string | undefined }) {
  const { t } = useTranslation();
  const { used, submittedIds, editedIds, inStore, add, change, remove } = list;
  return (
    <>
      <Field label={t("machines.note")}><input name="note" className={ui.input} maxLength={300} /></Field>
      <Field label={t("machines.labour")} error={errorOf("labourCost")}><input name="labourCost" inputMode="decimal" className={ui.input} /></Field>
      <div className="grid gap-2 sm:col-span-2">
        {used.map((row) => {
          const sentIndex = submittedIds.indexOf(row.id);
          const rowError = sentIndex !== -1 && !editedIds.has(row.id) ? errorOf(`parts.${sentIndex}.quantity`) : undefined;
          return (
            <div key={row.id} className="grid gap-1">
              <div className="grid grid-cols-[1fr_5rem_auto] items-end gap-2">
                <Field label={t("machines.part")}>
                  <select className={ui.input} value={row.partId} onChange={(event) => change(row.id, { partId: event.target.value })}>
                    <option value="">{t("replan.choose")}</option>
                    {inStore.map((part) => <option key={part.id} value={part.id}>{part.name} ({part.onHand})</option>)}
                  </select>
                </Field>
                <Field label={t("machines.quantity")}><input type="number" min={1} className={ui.input} value={row.quantity} onChange={(event) => change(row.id, { quantity: event.target.value })} /></Field>
                <button type="button" className={ui.secondary} onClick={() => remove(row.id)}>{t("machines.remove")}</button>
              </div>
              {rowError && <p role="alert" className="text-sm text-danger">{rowError}</p>}
            </div>
          );
        })}
        {errorOf("parts") && <p className="text-sm text-danger">{errorOf("parts")}</p>}
        <button type="button" className={`${ui.secondary} justify-self-start`} onClick={add}>{t("machines.addUsed")}</button>
      </div>
    </>
  );
}

function Broken({ machine, parts }: { machine: MachineRow; parts: PartRow[] }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const { busy, problem, run, errorOf } = useAction(KEY);
  const list = usePartsUsed(parts, machine.typeId);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(() => call(`/api/machines/${machine.id}/repaired`, { body: { note: form.get("note"), labourCost: form.get("labourCost") || 0, parts: list.body() } }));
  };
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span>
          <strong>{machine.code}</strong> · {machine.type}
          {machine.problem && <span className="block text-sm text-muted">{machine.problem.note} · <When at={machine.problem.reportedAt} /></span>}
          {machine.laterJobs > 0 && (
            <span className="mt-1 inline-flex flex-wrap items-center gap-2 rounded-lg bg-danger-50 px-2.5 py-1 text-sm font-medium text-danger">
              {t("machines.laterJobs", { count: machine.laterJobs })}
              <Link href="/office/replan" className="underline">{t("machines.moveLater")}</Link>
            </span>
          )}
        </span>
        <button type="button" className={ui.secondary} aria-expanded={open} onClick={() => setOpen(!open)}>{t("machines.repaired")}</button>
      </div>
      {open && (
        <form className="mt-3 grid gap-3 rounded-xl bg-brand-50 p-4 sm:grid-cols-2" onSubmit={submit} noValidate>
          <WorkFields list={list} errorOf={errorOf} />
          <div className="sm:col-span-2">
            <Problem text={problem} />
            <button type="submit" className={`${ui.primary} mt-2`} disabled={busy}>{busy ? t("auth.wait") : t("machines.backToWork")}</button>
          </div>
        </form>
      )}
    </li>
  );
}

function Engine({ machine, parts }: { machine: MachineRow; parts: PartRow[] }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<"" | "plan" | "done">("");
  const { busy, problem, run } = useAction(KEY);
  const left = machine.hoursLeft!;
  const free = left - (machine.hoursBooked ?? 0);
  const toggle = (which: "plan" | "done") => setOpen(open === which ? "" : which);
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span>
          <strong>{machine.code}</strong> · {machine.type}
          <span aria-hidden className="my-2 block h-2 w-48 max-w-full overflow-hidden rounded-full bg-line">
            <span className={`block h-full rounded-full ${free<=0?"bg-danger":free<25?"bg-gold":"bg-brand-600"}`} style={{width:Math.max(0,Math.min(100,100*(1-free/Number(machine.interval))))+"%"}}/>
          </span>
          <span className="block text-sm text-muted">{t("machines.meter", { hours: machine.meter, last: machine.lastService })}{machine.hoursBooked ? ` · ${t("machines.booked", { hours: machine.hoursBooked })}` : ""}</span>
          {machine.plan && (
            <span className="block text-sm">
              {t("machines.planned")} <When at={machine.plan.startsAt} />{" "}
              {machine.plan.canCancel
                ? <button type="button" className="font-semibold underline" disabled={busy} onClick={() => void run(() => call(`/api/machines/${machine.id}/service-plan`, { method: "DELETE" }))}>{t("machines.cancelPlan")}</button>
                : <span className="text-muted">({t("machines.inProgress")})</span>}
            </span>
          )}
        </span>
        <span className="flex flex-wrap items-center gap-2 text-sm">
          <span className={`rounded-full px-3 py-1 font-semibold ${left <= 0 ? "bg-danger-50 text-danger" : free <= SOON ? "bg-gold-50 text-gold-700" : "bg-brand-50 text-brand-700"}`}>
            {left <= 0 ? t("machines.overdue", { hours: -left }) : t("machines.left", { hours: left })}
          </span>
          <button type="button" className={ui.secondary} aria-expanded={open === "plan"} onClick={() => toggle("plan")}>{t("machines.plan")}</button>
          <button type="button" className={ui.secondary} aria-expanded={open === "done"} onClick={() => toggle("done")}>{t("machines.done")}</button>
        </span>
      </div>
      <Problem text={problem} />
      {open === "plan" && <PlanForm machine={machine} close={() => setOpen("")} />}
      {open === "done" && <DoneForm machine={machine} parts={parts} close={() => setOpen("")} />}
    </li>
  );
}

function PlanForm({ machine, close }: { machine: MachineRow; close: () => void }) {
  const { t } = useTranslation();
  const { busy, problem, run, errorOf } = useAction(KEY);
  const [start] = useState(() => `${indiaDay(Date.now() + 86_400_000)}T08:00`);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(() => call(`/api/machines/${machine.id}/service-plan`, { body: { startsAt: fromInput(form.get("startsAt")), hours: form.get("hours") } }), close);
  };
  return (
    <form className="mt-3 grid gap-3 rounded-xl bg-brand-50 p-4 sm:grid-cols-2" onSubmit={submit} noValidate>
      <Field label={t("machines.starts")} error={errorOf("startsAt")}><input type="datetime-local" name="startsAt" className={ui.input} defaultValue={start} /></Field>
      <Field label={t("machines.takes")} error={errorOf("hours")}><input type="number" name="hours" step={0.5} min={0.5} className={ui.input} defaultValue={5} /></Field>
      <div className="sm:col-span-2">
        <Problem text={problem} />
        <button type="submit" className={`${ui.primary} mt-2`} disabled={busy}>{busy ? t("auth.wait") : t("machines.savePlan")}</button>
      </div>
    </form>
  );
}

function DoneForm({ machine, parts, close }: { machine: MachineRow; parts: PartRow[]; close: () => void }) {
  const { t } = useTranslation();
  const { busy, problem, run, errorOf } = useAction(KEY);
  const list = usePartsUsed(parts, machine.typeId);
  const [start] = useState(() => inputTime(Date.now() - 2 * 3_600_000));
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(
      () => call(`/api/machines/${machine.id}/service`, {
        body: { startsAt: fromInput(form.get("startsAt")), hours: form.get("hours"), meter: form.get("meter"), note: form.get("note"), labourCost: form.get("labourCost") || 0, parts: list.body() },
      }),
      close,
    );
  };
  return (
    <form className="mt-3 grid gap-3 rounded-xl bg-brand-50 p-4 sm:grid-cols-2" onSubmit={submit} noValidate>
      <Field label={t("machines.started")} error={errorOf("startsAt")}><input type="datetime-local" name="startsAt" className={ui.input} defaultValue={start} /></Field>
      <Field label={t("machines.took")} error={errorOf("hours")}><input type="number" name="hours" step={0.5} min={0.5} className={ui.input} defaultValue={2} /></Field>
      <Field label={t("machines.meterThen")} error={errorOf("meter")}><input name="meter" inputMode="decimal" className={ui.input} defaultValue={machine.meter ?? ""} /></Field>
      <WorkFields list={list} errorOf={errorOf} />
      <div className="sm:col-span-2">
        <Problem text={problem} />
        <button type="submit" className={`${ui.primary} mt-2`} disabled={busy}>{busy ? t("auth.wait") : t("machines.saveDone")}</button>
      </div>
    </form>
  );
}
