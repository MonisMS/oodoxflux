"use client";
import { Plus, Wrench } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Field } from "@/components/Field";
import { Badge, Notice, PageHeader, Section, Sheet, Paged, Tabs } from "@/components/kit";
import { When } from "@/components/When";
import { call } from "@/lib/api-client";
import { machineType } from "@/lib/machine-text";
import { ui } from "@/lib/ui";
import { useAction } from "@/lib/use-action";
import { useUrlTab } from "@/lib/useUrlTab";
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

/** Hours left before the service, after the jobs already booked. */
const freeHours = (machine: MachineRow) => (machine.hoursLeft ?? 0) - (machine.hoursBooked ?? 0);

export function MachinesScreen() {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const board = useQuery({ queryKey: [KEY], queryFn: () => call<MachineBoard>("/api/machines") });
  const data = board.data;
  // The office home links to one part of this page, which is only here once it has loaded.
  const loaded = data !== undefined;
  const [tab, setTab] = useUrlTab("show", ["service", "parts"], "service");
  const linkedTo = useRef(false);
  useEffect(() => {
    if (!loaded || linkedTo.current) return;
    linkedTo.current = true;
    if (window.location.hash === "#parts") setTab("parts");
    else if (window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
  }, [loaded, setTab]);
  const broken = data?.machines.filter((machine) => machine.status === "under_repair") ?? [];
  // The next service first, counting the hours already booked.
  const engines = (data?.machines.filter((machine) => machine.interval !== null) ?? []).sort((a, b) => freeHours(a) - freeHours(b));
  const low = data?.parts.filter((part) => part.low).length ?? 0;
  const others = data?.machines.filter((machine) => machine.interval === null) ?? [];
  return (
    <div className="grid gap-8">
      <PageHeader title={t("machines.title")} note={t("machines.intro")} />
      <Problem text={board.isError ? errorText(board.error) : undefined} />
      {board.isPending && <p className="text-muted">{t("jobs.loading")}</p>}
      {data && (
        <>
          {broken.length > 0 && (
            <div id="broken" className="scroll-mt-4"><Section title={<>{t("machines.broken")} <span className="font-normal text-muted">{broken.length}</span></>}>
              <Paged rows={broken} size={3}>{(page) => <div className="grid gap-2">{page.map((machine) => <Broken key={machine.id} machine={machine} parts={data.parts} />)}</div>}</Paged>
            </Section></div>
          )}
          <Tabs label={t("machines.title")} value={tab} onSelect={setTab} items={[
            { value: "service", label: t("machines.serviceTab"), count: engines.length },
            { value: "parts", label: <>{t("machines.parts")}{low > 0 && <span className="ml-2 align-middle"><Badge tone="bad">{t("machines.lowParts", { count: low })}</Badge></span>}</> },
          ]} />
          {tab === "service" && <div id="service" className="scroll-mt-4"><Section note={t("machines.serviceHelp")} title={t("machines.service")}>
            <Paged rows={engines} size={8}>{(page) => (
              <table className="data">
                <thead>
                  <tr>
                    <th>{t("machines.machine")}</th>
                    <th className="w-1/4">{t("machines.untilService")}</th>
                    <th className="num">{t("machines.meterNow")}</th>
                    <th className="num">{t("machines.lastService")}</th>
                    <th><span className="sr-only">{t("replan.action")}</span></th>
                  </tr>
                </thead>
                <tbody>{page.map((machine) => <Engine key={machine.id} machine={machine} parts={data.parts} />)}</tbody>
              </table>
            )}</Paged>
            <p className="mt-3 text-sm text-muted">{t("machines.noEngine")} {others.map((machine) => machine.code).sort().join(", ")}</p>
          </Section></div>}
          {tab === "parts" && <PartsSection board={data} />}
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
      <Field label={t("machines.note")}><input autoComplete="off" name="note" className={ui.input} maxLength={300} /></Field>
      <Field label={t("machines.labour")} error={errorOf("labourCost")}><input autoComplete="off" name="labourCost" inputMode="decimal" className={ui.input} /></Field>
      <div className="grid gap-3">
        {used.map((row) => {
          const sentIndex = submittedIds.indexOf(row.id);
          const rowError = sentIndex !== -1 && !editedIds.has(row.id) ? errorOf(`parts.${sentIndex}.quantity`) : undefined;
          return (
            <div key={row.id} className="grid gap-1">
              <div className="grid grid-cols-[1fr_5rem_auto] items-end gap-2">
                <Field label={t("machines.part")}>
                  <select name="partId" className={ui.input} value={row.partId} onChange={(event) => change(row.id, { partId: event.target.value })}>
                    <option value="">{t("replan.choose")}</option>
                    {inStore.map((part) => <option key={part.id} value={part.id}>{part.name} ({part.onHand})</option>)}
                  </select>
                </Field>
                <Field label={t("machines.quantity")}><input name="quantity" autoComplete="off" type="number" min={1} className={ui.input} value={row.quantity} onChange={(event) => change(row.id, { quantity: event.target.value })} /></Field>
                <button type="button" className={`${ui.ghost} px-2`} onClick={() => remove(row.id)}>{t("machines.remove")}</button>
              </div>
              {rowError && <p role="alert" className="text-sm text-danger">{rowError}</p>}
            </div>
          );
        })}
        {errorOf("parts") && <p className="text-sm text-danger">{errorOf("parts")}</p>}
        <button type="button" className={`${ui.ghost} justify-self-start`} onClick={add}><Plus size={16} aria-hidden /> {t("machines.addUsed")}</button>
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
    <Notice tone="bad">
      <p className="min-w-52 flex-1">
        <span className="font-semibold">{machine.code}</span> · {machineType(t, machine.type)}
        {machine.problem && <span className="block text-ink">{machine.problem.note} · <When at={machine.problem.reportedAt} /></span>}
        {machine.laterJobs > 0 && (
          <span className="block font-medium text-danger">
            {t("machines.laterJobs", { count: machine.laterJobs })}{" "}
            <Link href={`/office/replan?machine=${machine.id}`} className="underline underline-offset-2 pointer-coarse:inline-block pointer-coarse:py-2">{t("machines.moveLater")}</Link>
          </span>
        )}
      </p>
      <button type="button" className={ui.secondary} aria-haspopup="dialog" onClick={() => setOpen(true)}>{t("machines.repaired")}</button>
      <Sheet title={`${t("machines.repaired")}: ${machine.code}`} note={machine.problem?.note} open={open} onClose={() => setOpen(false)}>
        <form className="grid gap-4" onSubmit={submit} noValidate>
          <WorkFields list={list} errorOf={errorOf} />
          <Problem text={problem} />
          <button type="submit" className={`${ui.primary} justify-self-start`} disabled={busy}>{busy ? t("auth.wait") : t("machines.backToWork")}</button>
        </form>
      </Sheet>
    </Notice>
  );
}

function Engine({ machine, parts }: { machine: MachineRow; parts: PartRow[] }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<"" | "plan" | "done">("");
  const { busy, problem, run } = useAction(KEY);
  const left = machine.hoursLeft!;
  const free = freeHours(machine);
  const needsService = free <= 0;
  const [tone, bar] = needsService ? ["bad", "bg-danger"] as const : free <= SOON ? ["warn", "bg-gold"] as const : ["neutral", "bg-brand-600"] as const;
  const badge = <Badge tone={tone}>{left < 0 ? t("machines.overdue", { hours: -left }) : t("machines.left", { hours: left })}</Badge>;
  const action = needsService ? ui.secondary : ui.ghost;
  return (
    <tr>
      <td className="max-md:col-span-2!">
        <span className="flex flex-wrap items-center gap-2 font-medium">
          {machine.code}
          {needsService && <Badge tone="bad"><Wrench size={14} aria-hidden />{t("machines.serviceNeeded")}</Badge>}
        </span>
        <span className="block text-sm text-muted">{machineType(t, machine.type)}</span>
        <span className="block text-sm text-muted md:hidden">{t("machines.meter", { hours: machine.meter, last: machine.lastService })}</span>
      </td>
      <td className="max-md:pt-2!">
        <span className="flex items-center gap-3">
          <span aria-hidden className="block h-1.5 min-w-16 flex-1 overflow-hidden rounded-full bg-line">
            <span className={`block h-full rounded-full ${bar}`} style={{ width: `${Math.max(0, Math.min(100, 100 * (1 - free / Number(machine.interval))))}%` }} />
          </span>
          {badge}
        </span>
        {machine.hoursBooked ? <span className="mt-1 block text-sm text-muted">{t("machines.booked", { hours: machine.hoursBooked })}</span> : null}
        {machine.plan && (
          <span className="mt-1 block text-sm">
            {t("machines.planned")} <When at={machine.plan.startsAt} />{" "}
            {machine.plan.canCancel
              ? <button type="button" className="font-semibold text-brand-700 hover:underline pointer-coarse:min-h-11" disabled={busy} onClick={() => void run(() => call(`/api/machines/${machine.id}/service-plan`, { method: "DELETE" }))}>{t("machines.cancelPlan")}</button>
              : <span className="text-muted">({t("machines.inProgress")})</span>}
          </span>
        )}
        <Problem text={problem} />
      </td>
      <td className="num wide-only whitespace-nowrap">{t("machines.hours", { hours: machine.meter })}</td>
      <td className="num wide-only whitespace-nowrap">{t("machines.hours", { hours: machine.lastService })}</td>
      <td className="num">
        <span className="inline-flex gap-1.5 max-md:mt-1.5">
          <button type="button" className={action} aria-haspopup="dialog" onClick={() => setOpen("plan")}>{t(machine.plan ? "machines.changePlan" : "machines.plan")}</button>
          <button type="button" className={action} aria-haspopup="dialog" onClick={() => setOpen("done")}>{t("machines.done")}</button>
        </span>
        <Sheet title={`${t(open === "done" ? "machines.done" : "machines.plan")}: ${machine.code}`} note={t("machines.meter", { hours: machine.meter, last: machine.lastService })} open={open !== ""} onClose={() => setOpen("")}>
          {open === "plan" && <PlanForm machine={machine} close={() => setOpen("")} />}
          {open === "done" && <DoneForm machine={machine} parts={parts} close={() => setOpen("")} />}
        </Sheet>
      </td>
    </tr>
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
    <form className="grid gap-4" onSubmit={submit} noValidate>
      <Field label={t("machines.starts")} error={errorOf("startsAt")}><input type="datetime-local" name="startsAt" className={ui.input} defaultValue={start} /></Field>
      <Field label={t("machines.takes")} error={errorOf("hours")}><input autoComplete="off" type="number" name="hours" step={0.5} min={0.5} className={ui.input} defaultValue={5} /></Field>
      <Problem text={problem} />
      <button type="submit" className={`${ui.primary} justify-self-start`} disabled={busy}>{busy ? t("auth.wait") : t("machines.savePlan")}</button>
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
    <form className="grid gap-4" onSubmit={submit} noValidate>
      <Field label={t("machines.started")} error={errorOf("startsAt")}><input type="datetime-local" name="startsAt" className={ui.input} defaultValue={start} /></Field>
      <Field label={t("machines.took")} error={errorOf("hours")}><input autoComplete="off" type="number" name="hours" step={0.5} min={0.5} className={ui.input} defaultValue={2} /></Field>
      <Field label={t("machines.meterThen")} error={errorOf("meter")}><input autoComplete="off" name="meter" inputMode="decimal" className={ui.input} defaultValue={machine.meter ?? ""} /></Field>
      <WorkFields list={list} errorOf={errorOf} />
      <Problem text={problem} />
      <button type="submit" className={`${ui.primary} justify-self-start`} disabled={busy}>{busy ? t("auth.wait") : t("machines.saveDone")}</button>
    </form>
  );
}
