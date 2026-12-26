"use client";
import { Plus } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Field } from "@/components/Field";
import { Badge, Empty, Notice, PageHeader, Section, Sheet, Stats, Tabs, Paged } from "@/components/kit";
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
  const [adding, setAdding] = useState(false);
  const data = board.data;
  return (
    <div className="grid gap-8">
      <PageHeader
        title={t("tools.title")}
        note={t("tools.intro")}
        actions={data && <button type="button" className={ui.primary} aria-haspopup="dialog" onClick={() => setAdding(true)}><Plus size={17} aria-hidden /> {t("tools.add")}</button>}
      />
      <Problem text={board.isError ? errorText(board.error) : undefined} />
      {board.isPending && <p className="text-muted">{t("jobs.loading")}</p>}
      {data && (
        <>
          <Counts board={data} />
          <div className="grid items-start gap-x-10 gap-y-8 xl:grid-cols-[minmax(0,1fr)_20rem]">
            <div className="grid gap-8">
              <OutList out={data.out} />
              <Unbilled rows={data.unbilled} />
              <WaitingList board={data} />
            </div>
            <Store store={data.store} />
          </div>
          <Sheet title={t("tools.add")} note={t("tools.waitingHelp")} open={adding} onClose={() => setAdding(false)}>
            <AddFarmer serviceId={data.serviceId} today={today} />
          </Sheet>
        </>
      )}
    </div>
  );
}

function Counts({ board }: { board: ToolBoard }) {
  const { t } = useTranslation();
  const late = board.out.filter((row) => row.lateDays > 0).length;
  const usable = (kind: ToolKind) => board.store.filter((tool) => tool.kind === kind && tool.condition !== "damaged").length;
  return (
    <Stats
      items={[
        ...TOOL_KINDS.map((kind) => ({ label: t("tools.inStore", { tool: t(`tools.kind.${kind}`) }), value: usable(kind) })),
        { label: t("tools.withFarmers"), value: board.out.length },
        { label: t("tools.late"), value: late, tone: late > 0 ? "bad" : "neutral" },
      ]}
    />
  );
}

const useVillage = () => {
  const { i18n } = useTranslation();
  return (row: { villageName: string; villageNameHi: string | null }) => (i18n.language === "hi" && row.villageNameHi) || row.villageName;
};

function OutList({ out }: { out: ToolOut[] }) {
  const { t } = useTranslation();
  const village = useVillage();
  const [open, setOpen] = useState<number | null>(null);
  const [settled, setSettled] = useState<{ name: string; result: Settlement } | null>(null);
  const taking = out.find((row) => row.id === open);
  const rows = [...out].sort((a, b) => b.lateDays - a.lateDays);
  const close = () => { setOpen(null); setSettled(null); };
  return (
    <Section title={t("tools.outTitle")}>
      {out.length === 0 ? <Empty>{t("tools.nobodyHas")}</Empty> : (
        <Paged rows={rows}>{(page) => (
          <table className="data">
            <thead>
              <tr>
                <th>{t("tools.which")}</th>
                <th>{t("home.farmer")}</th>
                <th>{t("tools.due")}</th>
                <th><span className="sr-only">{t("replan.action")}</span></th>
              </tr>
            </thead>
            <tbody>
              {page.map((row) => (
                <tr key={row.id}>
                  <td>
                    <span className="font-medium">{row.code}</span>
                    <span className="block text-sm text-muted">{t(`tools.kind.${row.kind}`)}</span>
                  </td>
                  <td>
                    <span className="text-ink">{row.farmerName}</span>
                    <span className="block text-sm text-muted">{village(row)}, <a className="hover:underline" href={`tel:${row.phone}`}>{row.phone}</a></span>
                  </td>
                  <td>
                    <span className="mr-2 md:hidden">{t("tools.due")}</span><Day day={row.dueOn} />
                    {row.lateDays > 0 && <span className="mt-1 block"><Badge tone="bad">{t("tools.lateBy", { count: row.lateDays })}, {rupees(row.lateFee)}</Badge></span>}
                  </td>
                  <td className="num end"><button type="button" className={ui.secondary} aria-haspopup="dialog" onClick={() => setOpen(row.id)}>{t("tools.takeBack")}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}</Paged>
      )}
      <Sheet
        open={Boolean(settled ?? taking)}
        title={settled ? t("tools.isBack", { name: settled.name }) : `${t("tools.takeBack")}: ${taking?.code}`}
        note={settled ? undefined : taking?.farmerName}
        onClose={close}
      >
        {settled ? <Receipt result={settled.result} close={close} /> : taking && <ReturnForm row={taking} done={(result) => setSettled({ name: `${taking.code}, ${taking.farmerName}`, result })} />}
      </Sheet>
    </Section>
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
    <form className="grid gap-4" onSubmit={submit} noValidate>
      <p className="text-muted">{t("tools.conditionOut")}: {t(`tools.condition.${row.conditionOut}`)}</p>
      <Field label={t("tools.conditionNow")} error={errorOf("condition")}>
        <select name="condition" className={ui.input} value={condition} onChange={(event) => { setCondition(event.target.value); if (event.target.value === "good") setDamage(""); }}>
          {["good", "worn", "damaged", "lost"].map((name) => <option key={name} value={name}>{t(`tools.condition.${name}`)}</option>)}
        </select>
      </Field>
      {condition !== "good" && (
        <>
          <Field label={t("tools.damage")} error={errorOf("damageCharge")}>
            <input name="damage" autoComplete="off" inputMode="decimal" className={ui.input} value={damage} aria-invalid={Boolean(errorOf("damageCharge"))} onChange={(event) => setDamage(event.target.value)} />
          </Field>
          <Field label={t("tools.damageNote")} error={errorOf("damageNote")}>
            <input autoComplete="off" name="damageNote" className={ui.input} maxLength={200} aria-invalid={Boolean(errorOf("damageNote"))} />
          </Field>
        </>
      )}
      {refund > 0 && <PayFields label={t("tools.refundHow")} method={method} setMethod={setMethod} error={errorOf("reference")} />}
      <Lines rows={[[t("tools.rentLine", { count: row.rentDays }), row.rent], ...(row.lateDays > 0 ? [[t("tools.lateLine", { count: row.lateDays }), row.lateFee] as [string, string]] : []), [t("tools.refund"), refund]]} />
      <Problem text={problem} />
      <button type="submit" className={`${ui.primary} justify-self-start`} disabled={busy}>{busy ? t("auth.wait") : t("tools.saveReturn")}</button>
    </form>
  );
}

const Lines = ({ rows }: { rows: [string, string | number][] }) => (
  <dl className="divide-y divide-line border-y border-line">
    {rows.map(([label, amount]) => (
      <div key={label} className="flex justify-between gap-4 py-2"><dt className="text-muted">{label}</dt><dd className="font-semibold">{rupees(amount)}</dd></div>
    ))}
  </dl>
);

function Receipt({ result, close }: { result: Settlement; close: () => void }) {
  const { t } = useTranslation();
  return (
    <div role="status" className="grid gap-5">
      <Lines rows={[
        [t("tools.rentLine", { count: result.rentDays }), result.rent],
        ...(result.lateDays > 0 ? [[t("tools.lateLine", { count: result.lateDays }), result.lateFee] as [string, string]] : []),
        ...(Number(result.damage) > 0 ? [[t("tools.damage"), result.damage] as [string, string]] : []),
        [t("tools.refund"), result.refund],
        [t("tools.onBill"), result.billed],
      ]} />
      <button type="button" className={`${ui.secondary} justify-self-start`} onClick={close}>{t("tools.close")}</button>
    </div>
  );
}

function WaitingList({ board }: { board: ToolBoard }) {
  const { t } = useTranslation();
  const village = useVillage();
  const [kind, setKind] = useState<ToolKind>(TOOL_KINDS[0]);
  const [open, setOpen] = useState<number | null>(null);
  const of = (which: ToolKind) => board.waiting.filter((row) => row.kind === which);
  const list = of(kind);
  const handing = board.waiting.find((row) => row.bookingId === open && row.ready);
  return (
    <Section title={t("tools.waitingTitle")} note={t("tools.waitingHelp")}>
      <Tabs label={t("tools.waitingTitle")} value={kind} items={TOOL_KINDS.map((each) => ({ value: each, label: t(`tools.kind.${each}`), count: of(each).length }))} onSelect={setKind} />
      {list.length === 0 ? <p className="py-8 text-center text-muted">{t("tools.nobodyWaits")}</p> : (
        <Paged key={kind} rows={list}>{(page) => (
          <table className="data md:mt-2">
            <thead>
              <tr>
                <th>{t("home.farmer")}</th>
                <th>{t("tools.fromDay")}</th>
                <th>{t("tools.howLong")}</th>
                <th><span className="sr-only">{t("replan.action")}</span></th>
              </tr>
            </thead>
            <tbody>
              {page.map((row) => (
                <tr key={row.bookingId}>
                  <td>
                    <span className="font-medium"><span className="font-normal text-muted">{row.position}.</span> {row.farmerName}</span>
                    <span className="block text-sm text-muted">{village(row)}, {row.phone}</span>
                    {row.movedUp && <span className="block text-sm text-gold-700">{t("tools.movedUp", { reason: row.movedUp })}</span>}
                  </td>
                  <td className="whitespace-nowrap" data-label={t("tools.fromDay")}><Day day={row.preferredDate} /><span className="md:hidden">, {t("tools.days", { count: row.days })}</span></td>
                  <td className="wide-only">{t("tools.days", { count: row.days })}</td>
                  <td className="num end">
                    {row.ready
                      ? <button type="button" className={ui.secondary} aria-haspopup="dialog" onClick={() => setOpen(row.bookingId)}>{t("tools.handOut")}</button>
                      : <span className="text-sm text-muted">{t("tools.waits")}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}</Paged>
      )}
      {handing && (
        <Sheet open title={`${t("tools.handOut")}: ${t(`tools.kind.${handing.kind}`)}`} note={`${handing.farmerName}, ${village(handing)}`} onClose={() => setOpen(null)}>
          <HandOutForm row={handing} store={board.store} deposit={board.deposit} done={() => setOpen(null)} />
        </Sheet>
      )}
    </Section>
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
    <form className="grid gap-4" onSubmit={submit} noValidate>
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
        <input autoComplete="off" name="days" type="number" min={1} max={30} defaultValue={row.days} className={ui.input} aria-invalid={Boolean(errorOf("days"))} />
      </Field>
      <PayFields label={t("tools.depositHow", { amount: rupees(deposit) })} method={method} setMethod={setMethod} error={errorOf("reference")} />
      <Problem text={problem} />
      <button type="submit" className={`${ui.primary} justify-self-start`} disabled={busy || !selected}>{busy ? t("auth.wait") : t("tools.saveOut")}</button>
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
  const localizedDateError = errorOf("preferredDate");
  return (
    <form className="grid gap-4" onSubmit={submit} noValidate>
      <Field label={t("auth.phone")} error={errorOf("phone") && t("errors.phone")}>
        <input name="phone" type="tel" inputMode="numeric" className={ui.input} autoComplete="off" />
      </Field>
      <Field label={t("tools.which")}>
        <select name="toolKind" className={ui.input}>{TOOL_KINDS.map((kind) => <option key={kind} value={kind}>{t(`tools.kind.${kind}`)}</option>)}</select>
      </Field>
      <Field label={t("tools.howLong")} error={errorOf("estimatedQuantity") && t("tools.errors.days")}>
        <input autoComplete="off" name="days" type="number" min={1} max={30} step={1} defaultValue={2} className={ui.input} />
      </Field>
      <Field label={t("tools.fromDay")} error={localizedDateError}>
        <input name="date" type="date" min={today} defaultValue={today} className={ui.input} />
      </Field>
      <Problem text={problem} />
      {message && (
        <Notice tone={message === "added" ? "good" : "warn"} role="status">
          {message === "added" ? t("tools.added") : <p>{t("tools.unknown")} <Link className="font-semibold underline" href="/office/farmers">{t("menu.farmers")}</Link></p>}
        </Notice>
      )}
      <button type="submit" className={`${ui.primary} justify-self-start`} disabled={busy}>{busy ? t("auth.wait") : t("tools.add")}</button>
    </form>
  );
}

function Unbilled({ rows }: { rows: ToolBoard["unbilled"] }) {
  const { t } = useTranslation();
  const { busy, problem, run } = useAction("tools");
  if (rows.length === 0) return null;
  return (
    <Section title={t("tools.unbilled")}>
      <Paged rows={rows}>{(page) => (
        <ul className="divide-y divide-line border-y border-line">
          {page.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <span><span className="font-medium">{row.code}</span> · {row.farmerName}</span>
              <button type="button" className={ui.secondary} disabled={busy} onClick={() => void run(() => call(`/api/tool-checkouts/${row.id}/bill`, { method: "POST" }))}>{t("tools.makeBill")}</button>
            </li>
          ))}
        </ul>
      )}</Paged>
      <Problem text={problem} />
    </Section>
  );
}

/** Every tool in the store, and the ones to repair. */
function Store({ store }: { store: StoreTool[] }) {
  const { t } = useTranslation();
  const { busy, problem, run } = useAction("tools");
  const damaged = store.filter((tool) => tool.condition === "damaged");
  return (
    <div className="grid gap-8">
      {damaged.length > 0 && (
        <Section title={t("tools.toRepair")}>
          <Paged rows={damaged}>{(page) => (
            <ul className="divide-y divide-line border-y border-line">
              {page.map((tool) => (
                <li key={tool.id} className="flex items-center justify-between gap-3 py-3">
                  <span><span className="font-medium">{tool.code}</span><span className="block text-sm text-muted">{t(`tools.kind.${tool.kind}`)}</span></span>
                  <button type="button" className={ui.secondary} disabled={busy} onClick={() => void run(() => call(`/api/tools/${tool.id}/repaired`, { method: "POST" }))}>{t("tools.repaired")}</button>
                </li>
              ))}
            </ul>
          )}</Paged>
          <Problem text={problem} />
        </Section>
      )}
      <Section title={<>{t("tools.stockList")} <span className="font-normal text-muted">{store.length}</span></>}>
        <Paged rows={store}>{(page) => (
          <ul className="divide-y divide-line border-y border-line">
            {page.map((tool) => (
              <li key={tool.id} className="flex items-center justify-between gap-3 py-2">
                <span><span className="font-medium">{tool.code}</span> <span className="ml-1 text-sm text-muted">{t(`tools.kind.${tool.kind}`)}</span></span>
                {tool.condition === "good" ? <span className="text-sm text-muted">{t("tools.condition.good")}</span> : <Badge tone={tool.condition === "damaged" ? "bad" : "warn"}>{t(`tools.condition.${tool.condition}`)}</Badge>}
              </li>
            ))}
          </ul>
        )}</Paged>
      </Section>
    </div>
  );
}
