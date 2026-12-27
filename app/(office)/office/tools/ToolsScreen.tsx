"use client";
import { Plus } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Field } from "@/components/Field";
import { Badge, Empty, Notice, PageHeader, Section, Segments, Sheet, Stats, Tabs, Paged } from "@/components/kit";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { useAction } from "@/lib/use-action";
import { useUrlTab } from "@/lib/useUrlTab";
import { fromPaise, rupees, toPaise } from "@/shared/money";
import { PAYMENT_METHODS } from "@/shared/schemas/billing";
import { smsLink } from "@/shared/sms";
import { TOOL_CHECK_ITEMS, TOOL_KINDS, type Settlement, type StoreTool, type ToolBoard, type ToolCheckItem, type ToolInspectionEntry, type ToolKind, type ToolOut, type ToolWaiting } from "@/shared/schemas/tools";
import { OnlyOne } from "../board/parts";
import { FarmerBox } from "../new-booking/FarmerBox";
import { Day, Problem, useErrorText } from "../khata/parts";

type Checks = Record<ToolCheckItem, { ok: boolean; note: string }>;
const allFine = () => Object.fromEntries(TOOL_CHECK_ITEMS.map((item) => [item, { ok: true, note: "" }])) as Checks;
const toSend = (checks: Checks): ToolInspectionEntry[] => TOOL_CHECK_ITEMS.map((item) => ({ item, ok: checks[item].ok, ...(!checks[item].ok && { note: checks[item].note.trim() }) }));

/** The parts looked at when a tool goes out and when it comes back. */
function Checklist({ title, checks, onChange, before, errorOf }: {
  title: string; checks: Checks; onChange: (checks: Checks) => void; before?: ToolInspectionEntry[]; errorOf: (field: string) => string | undefined;
}) {
  const { t } = useTranslation();
  return (
    <fieldset>
      <legend className="text-sm font-medium">{title}</legend>
      <ul className="mt-1.5 divide-y divide-line border-y border-line">
        {TOOL_CHECK_ITEMS.map((item, index) => {
          const { ok, note } = checks[item];
          const was = before?.find((entry) => entry.item === item);
          const problem = errorOf(`inspection.${index}.note`) ?? errorOf(`inspection.${index}`);
          return (
            <li key={item} className="grid gap-2 py-2">
              <div className="flex items-center justify-between gap-3">
                <span>
                  {t(`tools.check.${item}`)}
                  {was && !was.ok && <span className="block text-sm text-gold-700">{t("tools.checkOutWas")}: {was.note}</span>}
                </span>
                <Segments label={t(`tools.check.${item}`)} value={ok ? "ok" : "issue"} onSelect={(value) => onChange({ ...checks, [item]: { ok: value === "ok", note } })}
                  items={[{ value: "ok", label: t("tools.checkOk") }, { value: "issue", label: t("tools.checkIssue") }]} />
              </div>
              {!ok && (
                <Field label={t("tools.checkNotePlaceholder")} error={problem}>
                  <input className={ui.input} autoComplete="off" maxLength={200} value={note} aria-invalid={Boolean(problem)} onChange={(event) => onChange({ ...checks, [item]: { ok, note: event.target.value } })} />
                </Field>
              )}
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}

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
  const [billed, setBilled] = useState<{ name: string; result: Settlement } | null>(null);
  const data = board.data;
  // A link to one farmer in the waiting list opens that list.
  const linked = useSearchParams().get("booking") !== null;
  const [first] = useState(linked ? "waiting" as const : "out" as const);
  const [tab, setTab] = useUrlTab("show", ["out", "waiting", "store"], first);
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
          <Counts board={data} onOpen={setTab} />
          <Tabs label={t("tools.title")} value={tab} onSelect={setTab} items={[
            { value: "out", label: t("tools.outTitle"), count: data.out.length },
            { value: "waiting", label: t("tools.waitingTitle"), count: data.waiting.length },
            { value: "store", label: t("tools.storeTab"), count: data.store.length },
          ]} />
          {tab === "out" && (
            <>
              <Unbilled rows={data.unbilled} onSettled={(name, result) => setBilled({ name, result })} />
              <OutList out={data.out} />
            </>
          )}
          {tab === "waiting" && <WaitingList board={data} />}
          {tab === "store" && <Store store={data.store} />}
          <Sheet title={t("tools.add")} note={t("tools.waitingHelp")} open={adding} onClose={() => setAdding(false)}>
            <AddFarmer serviceId={data.serviceId} today={today} />
          </Sheet>
          <Sheet title={billed?.name ?? ""} open={billed !== null} onClose={() => setBilled(null)}>
            {billed && <Receipt result={billed.result} close={() => setBilled(null)} />}
          </Sheet>
        </>
      )}
    </div>
  );
}

function Counts({ board, onOpen }: { board: ToolBoard; onOpen: (tab: "out" | "store") => void }) {
  const { t } = useTranslation();
  const late = board.out.filter((row) => row.lateDays > 0).length;
  const usable = (kind: ToolKind) => board.store.filter((tool) => tool.kind === kind && tool.condition !== "damaged").length;
  return (
    <Stats
      items={[
        ...TOOL_KINDS.map((kind) => ({ label: t("tools.inStore", { tool: t(`tools.kind.${kind}`) }), value: usable(kind), onSelect: () => onOpen("store") })),
        { label: t("tools.withFarmers"), value: board.out.length, onSelect: () => onOpen("out") },
        { label: t("tools.late"), value: late, onSelect: () => onOpen("out"), tone: late > 0 ? "bad" : "neutral" },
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
  const [calling, setCalling] = useState<number | null>(null);
  const called = out.find((row) => row.id === calling);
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
                    <Link href={`/office/farmers/${row.farmerId}`} className="relative z-10 pointer-coarse:inline-block pointer-coarse:py-1 text-ink hover:underline">{row.farmerName}</Link>
                    <span className="block text-sm text-muted">{village(row)}, <a className="hover:underline" href={`tel:${row.phone}`}>{row.phone}</a></span>
                  </td>
                  <td>
                    <span className="mr-2 md:hidden">{t("tools.due")}</span><Day day={row.dueOn} />
                    {row.lateDays > 0 && <span className="mt-1 block"><Badge tone="bad">{t("tools.lateBy", { count: row.lateDays })}, {rupees(row.lateFee)}</Badge></span>}
                    {row.lastContactNote && <span className="mt-1 block text-sm text-muted">{t("tools.lastContact")}: {row.lastContactNote}</span>}
                  </td>
                  <td className="num end">
                    <span className="flex flex-wrap justify-end gap-1.5">
                      {row.lateDays > 0 && <button type="button" className={ui.quiet} aria-haspopup="dialog" onClick={() => setCalling(row.id)}>{t("tools.logCall")}</button>}
                      <button type="button" className={ui.ghost} aria-haspopup="dialog" onClick={() => setOpen(row.id)}>{t("tools.takeBack")}</button>
                    </span>
                  </td>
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
      {called && (
        <Sheet open title={`${t("tools.logCall")}: ${called.code}`} note={<>{called.farmerName}, <a className="underline" href={`tel:${called.phone}`}>{called.phone}</a></>} onClose={() => setCalling(null)}>
          <ContactForm row={called} close={() => setCalling(null)} />
        </Sheet>
      )}
    </Section>
  );
}

function ContactForm({ row, close }: { row: ToolOut; close: () => void }) {
  const { t } = useTranslation();
  const { busy, problem, run } = useAction("tools");
  const [note, setNote] = useState("");
  const rawText = `${t("app.name")}: ${t(`tools.kind.${row.kind}`)} ${row.code} — ${t("tools.lateBy", { count: row.lateDays })} (${rupees(row.lateFee)}).`;
  const isIOS = typeof navigator !== "undefined" && (/iPhone|iPad/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent)));
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (note.trim().length < 2) return;
        void run(() => call(`/api/tool-checkouts/${row.id}/contact`, { body: { note: note.trim() } }), close);
      }}
    >
      <div className="flex flex-wrap gap-2">
        <a href={`https://wa.me/91${row.phone}?text=${encodeURIComponent(rawText)}`} target="_blank" rel="noopener noreferrer" className={ui.secondary}>
          {t("messages.open")}
        </a>
        <a href={smsLink(row.phone, rawText, isIOS)} className={ui.secondary}>
          {t("messages.openSms")}
        </a>
      </div>
      <Field label={t("tools.callNote")}>
        <input name="note" autoComplete="off" className={ui.input} maxLength={200} value={note} onChange={(event) => setNote(event.target.value)} />
      </Field>
      <Problem text={problem} />
      <button type="submit" className={`${ui.primary} justify-self-start`} disabled={busy || note.trim().length < 2}>{busy ? t("auth.wait") : t("tools.saveCall")}</button>
    </form>
  );
}

function ReturnForm({ row, done }: { row: ToolOut; done: (result: Settlement) => void }) {
  const { t } = useTranslation();
  const { busy, problem, run, errorOf } = useAction("tools");
  const [condition, setCondition] = useState<string>(row.conditionOut);
  const [damage, setDamage] = useState("");
  const [method, setMethod] = useState("cash");
  const [confirmLostRefund, setConfirmLostRefund] = useState(false);
  const [checks, setChecks] = useState(allFine);
  const depositPaise = toPaise(row.deposit);
  // Until the amount can be read, nothing is worked out from it.
  const needsDamage = condition === "damaged" || condition === "lost";
  const damageValid = (damage.trim() === "" && !needsDamage) || /^\d{1,7}(\.\d{1,2})?$/.test(damage.trim());
  const damageError = errorOf("damageCharge") ?? (damageValid || damage.trim() === "" ? undefined : t("tools.errors.damage"));
  const damagePaise = damageValid ? toPaise(damage) : BigInt(0);
  const fromDepositPaise = damagePaise < depositPaise ? damagePaise : depositPaise;
  const extraDamagePaise = damagePaise > depositPaise ? damagePaise - depositPaise : BigInt(0);
  const refundPaise = depositPaise > damagePaise ? depositPaise - damagePaise : BigInt(0);
  const refund = fromPaise(refundPaise);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim() || undefined;
    void run(() => call<Settlement>(`/api/tool-checkouts/${row.id}/return`, {
      body: {
        condition,
        damageCharge: damage.trim() || undefined,
        damageNote: text("damageNote"),
        confirmLostRefund: condition === "lost" && damagePaise === BigInt(0) ? confirmLostRefund : undefined,
        method,
        reference: text("reference"),
        inspection: toSend(checks),
      },
    }), done);
  };
  return (
    <form className="grid gap-4" onSubmit={submit} noValidate>
      <p className="text-muted">{t("tools.conditionOut")}: {t(`tools.condition.${row.conditionOut}`)}</p>
      <Checklist title={t("tools.checkInTitle")} checks={checks} onChange={setChecks} before={row.inspectionOut} errorOf={errorOf} />
      <Field label={t("tools.conditionNow")} error={errorOf("condition")}>
        <select name="condition" className={ui.input} value={condition} onChange={(event) => { setCondition(event.target.value); setConfirmLostRefund(false); if (event.target.value === "good") setDamage(""); }}>
          {["good", "worn", "damaged", "lost"].map((name) => <option key={name} value={name}>{t(`tools.condition.${name}`)}</option>)}
        </select>
      </Field>
      {condition !== "good" && (
        <>
          <Field label={t("tools.damage")} error={damageError}>
            <input name="damage" autoComplete="off" inputMode="decimal" className={ui.input} value={damage} aria-invalid={Boolean(damageError)} onChange={(event) => setDamage(event.target.value)} />
          </Field>
          <Field label={t(condition === "lost" ? "tools.lostNote" : "tools.damageNote")} error={errorOf("damageNote")}>
            <input autoComplete="off" name="damageNote" className={ui.input} maxLength={200} aria-invalid={Boolean(errorOf("damageNote"))} />
          </Field>
        </>
      )}
      {condition === "lost" && damageValid && damagePaise === BigInt(0) && (
        <Notice tone="bad">
          <label className="flex items-start gap-3">
            <input name="confirmLostRefund" type="checkbox" className="mt-0.5 size-5 shrink-0 accent-danger" checked={confirmLostRefund} onChange={(event) => setConfirmLostRefund(event.target.checked)} />
            <span>{t("tools.lostConfirmLabel", { amount: rupees(refund) })}{errorOf("confirmLostRefund") && <span className="block font-medium">{errorOf("confirmLostRefund")}</span>}</span>
          </label>
        </Notice>
      )}
      {damageValid && refundPaise > BigInt(0) && <PayFields label={t("tools.refundHow")} method={method} setMethod={setMethod} error={errorOf("reference")} />}
      <Lines rows={[[t("tools.rentLine", { count: row.rentDays }), row.rent], ...(row.lateDays > 0 ? [[t("tools.lateLine", { count: row.lateDays }), row.lateFee] as [string, string]] : []),
        ...(fromDepositPaise > BigInt(0) ? [[t("tools.fromDeposit"), fromPaise(fromDepositPaise)] as [string, string]] : []),
        ...(extraDamagePaise > BigInt(0) ? [[t("tools.extraDamage"), fromPaise(extraDamagePaise)] as [string, string]] : []),
        [t("tools.refund"), damageValid ? refund : null]]} />
      <Problem text={problem} />
      <button type="submit" className={`${ui.primary} justify-self-start`} disabled={busy}>{busy ? t("auth.wait") : damageValid && refundPaise > BigInt(0) ? t("tools.saveReturnGive", { amount: rupees(refund) }) : t("tools.saveReturn")}</button>
    </form>
  );
}

const Lines = ({ rows }: { rows: [string, string | number | null][] }) => (
  <dl className="divide-y divide-line border-y border-line">
    {rows.map(([label, amount]) => (
      <div key={label} className="flex justify-between gap-4 py-2"><dt className="text-muted">{label}</dt><dd className="font-semibold">{amount === null ? "–" : rupees(amount)}</dd></div>
    ))}
  </dl>
);

function Receipt({ result, close }: { result: Settlement; close: () => void }) {
  const { t } = useTranslation();
  const damagePaise = toPaise(result.damage);
  const fromDepositPaise = toPaise(result.fromDeposit);
  const extraPaise = damagePaise > fromDepositPaise ? damagePaise - fromDepositPaise : BigInt(0);
  return (
    <div role="status" className="grid gap-5">
      <Lines rows={[
        [t("tools.rentLine", { count: result.rentDays }), result.rent],
        ...(result.lateDays > 0 ? [[t("tools.lateLine", { count: result.lateDays }), result.lateFee] as [string, string]] : []),
        ...(fromDepositPaise > BigInt(0) ? [[t("tools.fromDeposit"), result.fromDeposit] as [string, string]] : []),
        ...(extraPaise > BigInt(0) ? [[t("tools.extraDamage"), fromPaise(extraPaise)] as [string, string]] : []),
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
  // A link can open the list at one farmer: ?booking=12.
  const linked = Number(useSearchParams().get("booking"));
  const one = board.waiting.find((row) => row.bookingId === linked);
  const [chosen, setKind] = useState<ToolKind>(TOOL_KINDS[0]);
  const kind = one?.kind ?? chosen;
  const [open, setOpen] = useState<number | null>(null);
  const of = (which: ToolKind) => board.waiting.filter((row) => row.kind === which);
  const list = one ? [one] : of(kind);
  const handing = board.waiting.find((row) => row.bookingId === open && row.ready);
  return (
    <Section note={t("tools.waitingHelp")} title={t("tools.waitingTitle")}>
      {one ? <OnlyOne name={one.farmerName} /> : <Tabs label={t("tools.waitingTitle")} value={kind} items={TOOL_KINDS.map((each) => ({ value: each, label: t(`tools.kind.${each}`), count: of(each).length }))} onSelect={setKind} />}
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
                    <span className="font-medium"><span className="font-normal text-muted">{row.position}.</span> <Link href={`/office/farmers/${row.farmerId}`} className="relative z-10 pointer-coarse:inline-block pointer-coarse:py-1 hover:underline">{row.farmerName}</Link></span>
                    <span className="block text-sm text-muted">{village(row)}, <a className="hover:underline" href={`tel:${row.phone}`}>{row.phone}</a></span>
                    {row.movedUp && <span className="block text-sm text-gold-700">{t("tools.movedUp", { reason: row.movedUp })}</span>}
                  </td>
                  <td className="whitespace-nowrap" data-label={t("tools.fromDay")}><Day day={row.preferredDate} /><span className="md:hidden">, {t("tools.days", { count: row.days })}</span></td>
                  <td className="wide-only">{t("tools.days", { count: row.days })}</td>
                  <td className="num end">
                    {row.ready
                      ? <button type="button" className={ui.ghost} aria-haspopup="dialog" onClick={() => setOpen(row.bookingId)}>{t("tools.handOut")}</button>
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
  const [checks, setChecks] = useState(allFine);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (!selected) return;
    void run(() => call("/api/tools", { body: {
      bookingId: row.bookingId, toolId: selected.id, condition: form.get("condition"),
      days: form.get("days"), method, reference: form.get("reference") ?? undefined,
      inspection: toSend(checks),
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
      <Field label={t("tools.conditionNow")} error={errorOf("condition")}>
        <select key={selected?.id} name="condition" className={ui.input} defaultValue={selected?.condition}>
          <option value="good">{t("tools.condition.good")}</option>
          <option value="worn">{t("tools.condition.worn")}</option>
        </select>
      </Field>
      <Field label={t("tools.howLong")} error={errorOf("days")}>
        <input autoComplete="off" name="days" type="number" min={1} max={30} defaultValue={row.days} className={ui.input} aria-invalid={Boolean(errorOf("days"))} />
      </Field>
      <Checklist title={t("tools.checkOutTitle")} checks={checks} onChange={setChecks} errorOf={errorOf} />
      <PayFields label={t("tools.depositHow", { amount: rupees(deposit) })} method={method} setMethod={setMethod} error={errorOf("reference")} />
      <Problem text={problem} />
      <button type="submit" className={`${ui.primary} justify-self-start`} disabled={busy || !selected}>{busy ? t("auth.wait") : t("tools.saveOut", { amount: rupees(deposit) })}</button>
    </form>
  );
}

function AddFarmer({ serviceId, today }: { serviceId: number; today: string }) {
  const { t } = useTranslation();
  const { busy, problem, run, errorOf } = useAction("tools");
  const [phone, setPhone] = useState("");
  const [message, setMessage] = useState<"" | "unknown" | "added">("");
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    setMessage("");
    void run(async () => {
      const { farmer } = await call<{ farmer: { id: number } | null }>(`/api/farmers/lookup?phone=${encodeURIComponent(phone)}`);
      if (!farmer) return setMessage("unknown");
      await call("/api/bookings", { body: { farmerId: farmer.id, serviceId, toolKind: form.get("toolKind"), estimatedQuantity: form.get("days"), preferredDate: form.get("date") } });
      element.reset();
      setPhone("");
      setMessage("added");
    });
  };
  const localizedDateError = errorOf("preferredDate");
  return (
    <form className="grid gap-4" onSubmit={submit} noValidate>
      <Field label={t("auth.phone")} error={errorOf("phone") && t("errors.phone")}>
        <FarmerBox name="phone" label={t("auth.phone")} placeholder={t("desk.searchName")} autoComplete="off" className="h-10 bg-surface pointer-coarse:h-11" value={phone} onValue={setPhone} onFound={setPhone} />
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

function Unbilled({ rows, onSettled }: { rows: ToolBoard["unbilled"]; onSettled: (name: string, result: Settlement) => void }) {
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
              <button type="button" className={ui.ghost} disabled={busy} onClick={() => void run(() => call<Settlement>(`/api/tool-checkouts/${row.id}/bill`, { method: "POST" }), (result) => onSettled(`${row.code}, ${row.farmerName}`, result))}>{t("tools.makeBill")}</button>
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
                  <button type="button" className={ui.ghost} disabled={busy} onClick={() => void run(() => call(`/api/tools/${tool.id}/repaired`, { method: "POST" }))}>{t("tools.repaired")}</button>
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
