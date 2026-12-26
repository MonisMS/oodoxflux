"use client";
import { Minus, Pencil, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Notice } from "@/components/kit";
import { SpeakButton } from "@/components/SpeakButton";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { indiaDay } from "@/shared/dates";
import { formatAcres } from "@/shared/format";
import type { Listened } from "@/shared/schemas/desk";
import type { AskOptions } from "@/shared/schemas/portal";
import { MOST_MACHINES } from "@/shared/schemas/requests";
import { amountIn, worksIn } from "@/shared/spoken";

const NO_VILLAGES: never[] = [];
const TOOLS = ["battery_sprayer", "water_pump"] as const;
type Picked = Record<string, { machines: number; amount: string }>;
const LOOK_AGAIN = 15_000;
const LOOK_FOR = 10 * 60_000;

/** The farmer speaks, checks what was filled in, and sends it. Staff approve it, so nobody can book past the queue. */
export function AskForMachine({ token, options, listens, waiting }: {
  token: string; options: AskOptions;
  /** The server can write down a recording. */
  listens: boolean;
  /** Something they asked for has no time yet. */
  waiting: boolean;
}) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const empty = { picked: {} as Picked, fieldId: String(options.fields[0]?.id ?? ""), crop: "", preferredDate: "", note: "" };
  const [form, setForm] = useState<typeof empty | null>(null);
  const [heard, setHeard] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  // Each tool is a choice of its own, next to the machines.
  const choices = options.services.flatMap((service): { key: string; service: AskOptions["services"][number]; toolKind?: (typeof TOOLS)[number]; name: string }[] =>
    service.isTakeHome
      ? TOOLS.map((toolKind) => ({ key: toolKind, service, toolKind, name: t(`board.tool.${toolKind}`) }))
      : [{ key: service.code, service, name: (i18n.language === "hi" && service.nameHi) || service.name }],
  );
  const chosen = choices.filter(({ key }) => form?.picked[key]);
  const inField = chosen.some(({ service }) => !service.isTakeHome);

  // The time the office gives shows up by itself, for a while, so nobody has to pull to refresh.
  useEffect(() => {
    if (!waiting) return;
    const started = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - started > LOOK_FOR) clearInterval(timer);
      else if (document.visibilityState === "visible" && navigator.onLine) router.refresh();
    }, LOOK_AGAIN);
    return () => clearInterval(timer);
  }, [waiting, router]);

  function open(next: typeof empty, spoken: boolean) {
    setForm(next);
    setHeard(spoken);
    setSent(false);
    setProblem("");
    setFields({});
  }
  function fillFrom(said: Listened) {
    const named = worksIn(said.heard);
    const works = named.length > 0 ? named : said.serviceCode ? [{ serviceCode: said.serviceCode, toolKind: said.toolKind, machines: 1 }] : [];
    const field = options.fields.find((f) => f.id === said.fieldId) ?? options.fields[0];
    open({
      picked: Object.fromEntries(choices.flatMap(({ key, service, toolKind }) => {
        const work = works.find((one) => one.serviceCode === service.code && one.toolKind === toolKind);
        return work ? [[key, { machines: Math.min(work.machines, MOST_MACHINES), amount: amountIn(said.quantity, service.billingUnit, field?.acresPerBigha) ?? "" }]] : [];
      })),
      fieldId: String(field?.id ?? ""),
      crop: said.crop ?? "",
      preferredDate: said.inDays === undefined ? "" : indiaDay(Date.parse(`${options.today}T12:00:00+05:30`) + said.inDays * 86_400_000),
      note: said.heard,
    }, true);
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form) return;
    // Only the boxes on the screen are sent. An empty box is left out: no field means another field.
    const { picked, ...rest } = form;
    const shown = ["preferredDate", "note", ...(inField ? ["fieldId", "crop"] : [])];
    const body = {
      ...(Object.fromEntries(Object.entries(rest).filter(([key, value]) => shown.includes(key) && value.trim() !== "")) as Partial<typeof rest>),
      works: chosen.map(({ key, service, toolKind }) => ({ serviceId: service.id, toolKind, machines: picked[key]!.machines, estimatedQuantity: picked[key]!.amount.trim() || undefined })),
    };
    setProblem("");
    setFields({});
    const missing = (["crop", "preferredDate"] as const).filter((field) => (field !== "crop" || inField) && !body[field]).map((field) => [field, t(`ask.need.${field}`)]);
    if (chosen.length === 0) missing.push(["works", t("ask.need.serviceId")]);
    for (const { key } of chosen) {
      const amount = picked[key]!.amount.trim();
      if (amount && !(Number(amount) > 0 && Number(amount) <= 500)) missing.push([key, t("ask.need.estimatedQuantity")]);
    }
    if (missing.length > 0) return setFields(Object.fromEntries(missing));
    setBusy(true);
    try {
      await call(`/api/f/${token}/requests`, { body });
      setForm(null);
      setSent(true);
      router.refresh();
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      setFields(Object.fromEntries(Object.keys(error.fields).map((field) => [field, t(`ask.need.${field}`, error.fields[field]!)])));
      setProblem(error.status === 0 ? t("errors.noConnection") : t(`api.${error.code}`, error.message));
    } finally {
      setBusy(false);
    }
  }
  const wrong = (field: string) => fields[field] && <span className="mt-1 block text-sm text-danger">{fields[field]}</span>;
  const box = (key: Exclude<keyof typeof empty, "picked">) => ({
    name: key, className: `${ui.input} mt-1`, value: form![key], "aria-invalid": Boolean(fields[key]),
    onChange: (event: { target: { value: string } }) => setForm({ ...form!, [key]: event.target.value }),
  });
  return (
    <section className="space-y-3" aria-labelledby="ask-title">
      {sent && !form && <Notice tone="good" role="status">{t("ask.sent")}</Notice>}
      {!form && (
        <div className={`live-only ${ui.card} grid gap-5 px-4 py-6 sm:px-6`}>
          <h2 id="ask-title" className="text-center">{t("ask.button")}</h2>
          <SpeakButton big help={t("ask.sayHelp")} villages={NO_VILLAGES} listenAt={listens ? `/api/f/${token}/listen` : undefined} onHeard={fillFrom} />
          <button type="button" className={`${ui.secondary} min-h-13! w-full text-[1.0625rem]!`} onClick={() => open(empty, false)}><Pencil aria-hidden size={17} /> {t("ask.byHand")}</button>
        </div>
      )}
      {form && (
        <form onSubmit={send} noValidate className={`${ui.card} space-y-4 p-4 sm:p-5`}>
          <h2 id="ask-title">{t(heard ? "ask.checkTitle" : "ask.button")}</h2>
          {heard && <Notice tone="info" role="status"><span>{t("ask.heard")} <strong className="font-semibold">“{form.note}”</strong></span></Notice>}
          <fieldset aria-describedby={fields.works ? "works-problem" : undefined}>
            <legend className="font-medium">{t("ask.service")}</legend>
            <p className="text-sm text-muted">{t("ask.pickAll")}</p>
            <ul className="mt-2 grid gap-2">
              {choices.map(({ key, service, name }) => {
                const mine = form.picked[key];
                const change = (next: Partial<Picked[string]>) => setForm({ ...form, picked: { ...form.picked, [key]: { ...(mine ?? { machines: 1, amount: "" }), ...next } } });
                return (
                  <li key={key} className={`rounded-lg border ${mine ? "border-brand-600 bg-brand-50" : "border-line-strong bg-surface"}`}>
                    <label className="flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2 font-medium">
                      <input type="checkbox" name="works" value={key} checked={Boolean(mine)} className="size-5 shrink-0 accent-brand-600"
                        onChange={(event) => (event.target.checked ? change({}) : setForm({ ...form, picked: Object.fromEntries(Object.entries(form.picked).filter(([other]) => other !== key)) }))} />
                      {name}
                    </label>
                    {mine && (
                      <div className="grid gap-3 px-3 pb-3 sm:grid-cols-2">
                        <div role="group" aria-label={`${name}: ${t("ask.machines")}`}>
                          <span className="block text-sm">{t("ask.machines")}</span>
                          <span className="mt-1 flex items-center gap-2">
                            <button type="button" aria-label={t("ask.fewer")} disabled={mine.machines <= 1} className={`${ui.secondary} size-11 px-0!`} onClick={() => change({ machines: mine.machines - 1 })}><Minus aria-hidden size={18} /></button>
                            <output aria-live="polite" className="w-8 text-center text-lg font-semibold">{mine.machines}</output>
                            <button type="button" aria-label={t("ask.more")} disabled={mine.machines >= MOST_MACHINES} className={`${ui.secondary} size-11 px-0!`} onClick={() => change({ machines: mine.machines + 1 })}><Plus aria-hidden size={18} /></button>
                          </span>
                        </div>
                        <label className="block text-sm">{t(`ask.howMuch.${service.billingUnit}`)}
                          <input name={`amount-${key}`} inputMode="decimal" autoComplete="off" className={`${ui.input} mt-1`} value={mine.amount} aria-invalid={Boolean(fields[key])} onChange={(event) => change({ amount: event.target.value })} />
                          {wrong(key)}
                        </label>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            <span id="works-problem">{wrong("works")}</span>
          </fieldset>
          {inField && (
            <>
              <label className="block font-medium">{t("ask.field")}
                <select {...box("fieldId")}>
                  {options.fields.map((field) => <option key={field.id} value={field.id}>{field.label} ({formatAcres(field.acres)} {t("farmers.units.acre")})</option>)}
                  <option value="">{t("ask.otherField")}</option>
                </select>
                {wrong("fieldId")}
              </label>
              <label className="block font-medium">{t("ask.crop")}
                <select {...box("crop")}>
                  <option value="">{t("ask.choose")}</option>
                  {(["soybean", "wheat", "other"] as const).map((crop) => <option key={crop} value={crop}>{t(`requests.crops.${crop}`)}</option>)}
                </select>
                {wrong("crop")}
              </label>
            </>
          )}
          <label className="block font-medium">{t("ask.day")}
            <input type="date" min={options.today} max={options.last} {...box("preferredDate")} />
            {wrong("preferredDate")}
          </label>
          <label className="block font-medium">{t(heard ? "ask.words" : "ask.note")}
            <textarea rows={2} maxLength={500} autoComplete="off" {...box("note")} />
          </label>
          <p className="text-sm text-muted">{t("ask.help")}</p>
          {problem && <Notice tone="bad" role="alert">{problem}</Notice>}
          <div className="grid gap-2 sm:grid-cols-2">
            <button type="submit" className={`${ui.primary} min-h-13! text-[1.0625rem]!`} disabled={busy}>{t(busy ? "auth.wait" : "ask.send")}</button>
            <button type="button" className={`${ui.secondary} min-h-13! text-[1.0625rem]!`} disabled={busy} onClick={() => setForm(null)}>{t("ask.cancel")}</button>
          </div>
        </form>
      )}
    </section>
  );
}
