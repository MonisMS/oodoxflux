"use client";
import { Pencil } from "lucide-react";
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
import { amountIn } from "@/shared/spoken";

const NO_VILLAGES: never[] = [];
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
  const empty = { serviceId: "", toolKind: "", fieldId: String(options.fields[0]?.id ?? ""), crop: "", preferredDate: "", estimatedQuantity: "", note: "" };
  const [form, setForm] = useState<typeof empty | null>(null);
  const [heard, setHeard] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const service = options.services.find((s) => String(s.id) === form?.serviceId);
  const name = (item: { name: string; nameHi: string }) => (i18n.language === "hi" && item.nameHi) || item.name;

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
    const work = options.services.find((s) => s.code === said.serviceCode);
    const field = options.fields.find((f) => f.id === said.fieldId) ?? options.fields[0];
    open({
      serviceId: work ? String(work.id) : "",
      toolKind: said.toolKind ?? "",
      fieldId: String(field?.id ?? ""),
      crop: said.crop ?? "",
      preferredDate: said.inDays === undefined ? "" : indiaDay(Date.parse(`${options.today}T12:00:00+05:30`) + said.inDays * 86_400_000),
      estimatedQuantity: (work && amountIn(said.quantity, work.billingUnit, field?.acresPerBigha)) ?? "",
      note: said.heard,
    }, true);
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form) return;
    // Only the boxes on the screen are sent. An empty box is left out: no field means another field.
    const shown = ["serviceId", "preferredDate", "estimatedQuantity", "note", ...(service?.isTakeHome ? ["toolKind"] : ["fieldId", "crop"])];
    const body = Object.fromEntries(Object.entries(form).filter(([key, value]) => shown.includes(key) && value.trim() !== ""));
    setProblem("");
    setFields({});
    const missing = ["serviceId", ...(service ? [service.isTakeHome ? "toolKind" : "crop"] : []), "preferredDate"].filter((field) => !body[field]);
    if (body.estimatedQuantity && !(Number(body.estimatedQuantity) > 0 && Number(body.estimatedQuantity) <= 500)) missing.push("estimatedQuantity");
    if (missing.length > 0) return setFields(Object.fromEntries(missing.map((field) => [field, t(`ask.need.${field}`)])));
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
  const box = (key: keyof typeof empty) => ({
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
          <label className="block font-medium">{t("ask.service")}
            <select {...box("serviceId")} onChange={(event) => setForm({ ...form, serviceId: event.target.value, estimatedQuantity: "" })}>
              <option value="">{t("ask.choose")}</option>
              {options.services.map((item) => <option key={item.id} value={item.id}>{name(item)}</option>)}
            </select>
            {wrong("serviceId")}
          </label>
          {service?.isTakeHome && (
            <label className="block font-medium">{t("ask.tool")}
              <select {...box("toolKind")}>
                <option value="">{t("ask.choose")}</option>
                <option value="battery_sprayer">{t("board.tool.battery_sprayer")}</option>
                <option value="water_pump">{t("board.tool.water_pump")}</option>
              </select>
              {wrong("toolKind")}
            </label>
          )}
          {service && !service.isTakeHome && (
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
          {service && (
            <label className="block font-medium">{t(`ask.howMuch.${service.billingUnit}`)}
              <input inputMode="decimal" autoComplete="off" {...box("estimatedQuantity")} />
              {wrong("estimatedQuantity")}
            </label>
          )}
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
