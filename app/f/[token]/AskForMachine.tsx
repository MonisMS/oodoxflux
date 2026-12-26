"use client";
import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { CalendarDate } from "@/components/CalendarDate";
import { Notice } from "@/components/kit";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { formatAcres } from "@/shared/format";
import type { AskOptions } from "@/shared/schemas/portal";

/** The farmer asks for a machine. Staff check it and confirm, so nobody can book past the queue. */
export function AskForMachine({ token, options }: { token: string; options: AskOptions }) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [serviceId, setServiceId] = useState("");
  const service = options.services.find((s) => String(s.id) === serviceId);
  const name = (item: { name: string; nameHi: string }) => (i18n.language === "hi" && item.nameHi) || item.name;

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // An empty box is left out: no field means another field.
    const body = Object.fromEntries([...new FormData(event.currentTarget)].filter(([, value]) => value !== ""));
    setProblem("");
    setFields({});
    const missing = ["serviceId", ...(service ? [service.isTakeHome ? "toolKind" : "crop"] : []), "preferredDate"].filter((field) => !body[field]);
    if (missing.length > 0) return setFields(Object.fromEntries(missing.map((field) => [field, t(`ask.need.${field}`)])));
    setBusy(true);
    try {
      await call(`/api/f/${token}/requests`, { body });
      setOpen(false);
      setServiceId("");
      setSent(true);
      router.refresh();
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      setFields(Object.fromEntries(Object.keys(error.fields).map((field) => [field, t(`ask.need.${field}`, t(error.fields[field]!))])));
      setProblem(error.status === 0 ? t("errors.noConnection") : t(`api.${error.code}`, error.message));
    } finally {
      setBusy(false);
    }
  }
  const wrong = (field: string) => fields[field] && <span className="mt-1 block text-sm text-danger">{fields[field]}</span>;
  return (
    <section className="space-y-3">
      {sent && !open && <Notice tone="good" role="status">{t("ask.sent")}</Notice>}
      {options.open.length > 0 && (
        <div>
          <p className="text-muted">{t("ask.openTitle")}</p>
          <ul className="mt-1 font-medium">{options.open.map((item) => <li key={item.id}>{name(item)}, <CalendarDate day={item.day} /></li>)}</ul>
        </div>
      )}
      {!open && <button type="button" className={`live-only ${ui.secondary} w-full min-h-13! text-[1.0625rem]!`} onClick={() => { setOpen(true); setSent(false); }}><Plus aria-hidden size={18} /> {t("ask.button")}</button>}
      {open && (
        <form onSubmit={send} noValidate className={`${ui.card} space-y-4 p-4 sm:p-5`}>
          <h2>{t("ask.button")}</h2>
          <label className="block font-medium">{t("ask.service")}
            <select name="serviceId" className={`${ui.input} mt-1`} value={serviceId} onChange={(event) => setServiceId(event.target.value)} aria-invalid={Boolean(fields.serviceId)}>
              <option value="">{t("ask.choose")}</option>
              {options.services.map((item) => <option key={item.id} value={item.id}>{name(item)}</option>)}
            </select>
            {wrong("serviceId")}
          </label>
          {service?.isTakeHome && (
            <label className="block font-medium">{t("ask.tool")}
              <select name="toolKind" className={`${ui.input} mt-1`} defaultValue="" aria-invalid={Boolean(fields.toolKind)}>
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
                <select name="fieldId" className={`${ui.input} mt-1`} defaultValue={options.fields[0]?.id ?? ""} aria-invalid={Boolean(fields.fieldId)}>
                  {options.fields.map((field) => <option key={field.id} value={field.id}>{field.label} ({formatAcres(field.acres)} {t("farmers.units.acre")})</option>)}
                  <option value="">{t("ask.otherField")}</option>
                </select>
                {wrong("fieldId")}
              </label>
              <label className="block font-medium">{t("ask.crop")}
                <select name="crop" className={`${ui.input} mt-1`} defaultValue="" aria-invalid={Boolean(fields.crop)}>
                  <option value="">{t("ask.choose")}</option>
                  {(["soybean", "wheat", "other"] as const).map((crop) => <option key={crop} value={crop}>{t(`requests.crops.${crop}`)}</option>)}
                </select>
                {wrong("crop")}
              </label>
            </>
          )}
          <label className="block font-medium">{t("ask.day")}
            <input type="date" name="preferredDate" className={`${ui.input} mt-1`} min={options.today} max={options.last} aria-invalid={Boolean(fields.preferredDate)} />
            {wrong("preferredDate")}
          </label>
          <label className="block font-medium">{t("ask.note")}
            <input name="note" maxLength={200} autoComplete="off" className={`${ui.input} mt-1`} />
          </label>
          <p className="text-sm text-muted">{t("ask.help")}</p>
          {problem && <Notice tone="bad" role="alert">{problem}</Notice>}
          <div className="grid gap-2 sm:grid-cols-2">
            <button type="submit" className={`${ui.primary} min-h-13! text-[1.0625rem]!`} disabled={busy}>{t(busy ? "auth.wait" : "ask.send")}</button>
            <button type="button" className={`${ui.secondary} min-h-13! text-[1.0625rem]!`} disabled={busy} onClick={() => { setOpen(false); setServiceId(""); setFields({}); setProblem(""); }}>{t("ask.cancel")}</button>
          </div>
        </form>
      )}
    </section>
  );
}
