"use client";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Notice } from "@/components/kit";
import { SpeakButton } from "@/components/SpeakButton";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { indiaDay } from "@/shared/dates";
import { formatAcres, toAcres } from "@/shared/format";
import type { VillageItem } from "@/shared/schemas/farmers";
import type { RequestItem, ServiceOption } from "@/shared/schemas/requests";
import { understand, type Spoken } from "@/shared/spoken";
import { villageLabel } from "../farmers/VillagePicker";

export function BookFromRequestForm({
  request,
  services,
  villages,
  defaultDate,
  onBooked,
  onCancel,
}: {
  request: RequestItem;
  services: ServiceOption[];
  villages: VillageItem[];
  defaultDate: string;
  onBooked: (bookingId: number, queuePosition: number | null) => void;
  onCancel: () => void;
}) {
  const { t, i18n } = useTranslation();
  const serviceOf = (found: Spoken) => services.find((s) => s.code === found.serviceCode);
  /** The amount that was said, when it is in the unit this service is billed in. Bigha becomes acres by the field's own district. */
  function quantityOf(found: Spoken, service: ServiceOption | undefined, field: number | ""): string | undefined {
    if (!found.quantity || !service) return undefined;
    const { amount, unit } = found.quantity;
    if (unit === service.billingUnit) return String(amount);
    const villageId = request.fields.find((f) => f.id === field)?.villageId;
    const bigha = villages.find((v) => v.id === villageId)?.acresPerBigha;
    return unit === "bigha" && service.billingUnit === "acre" && bigha ? formatAcres(toAcres(amount.toFixed(2), "bigha", bigha)) : undefined;
  }
  // What the farmer said when the request was logged is already in the note, so nobody asks twice.
  const asked = request.asked;
  const [start] = useState(() => {
    const found = request.note ? understand(request.note, villages) : {};
    const day = found.inDays === undefined ? undefined : indiaDay(Date.parse(request.receivedAt) + found.inDays * 86_400_000);
    return { found, day: day !== undefined && day >= defaultDate ? day : undefined };
  });
  const [serviceId, setServiceId] = useState<number | "">(request.rentalServiceId ?? serviceOf(start.found)?.id ?? services[0]?.id ?? "");
  const [fieldId, setFieldId] = useState<number | "">(asked ? (asked.fieldId ?? "") : (request.fields[0]?.id ?? ""));
  const [crop, setCrop] = useState<"soybean" | "wheat" | "other" | "">(asked?.crop ?? start.found.crop ?? "");
  const [toolKind, setToolKind] = useState<"battery_sprayer" | "water_pump">(asked?.toolKind ?? start.found.toolKind ?? "battery_sprayer");
  const [preferredDate, setPreferredDate] = useState(asked && asked.preferredDate >= defaultDate ? asked.preferredDate : (start.day ?? defaultDate));
  const [estimatedQuantity, setEstimatedQuantity] = useState(() => quantityOf(start.found, services.find((s) => s.id === serviceId), fieldId) ?? "");
  const [filled, setFilled] = useState(Object.keys(start.found).some((key) => key !== "phone" && key !== "villageId"));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});

  const selectedService = services.find((s) => s.id === serviceId);
  const isTool = selectedService?.isTakeHome ?? false;

  function handleServiceChange(raw: string) {
    const nextId = raw ? Number(raw) : "";
    const nextService = services.find((s) => s.id === nextId);
    if (
      selectedService?.isTakeHome !== nextService?.isTakeHome ||
      selectedService?.billingUnit !== nextService?.billingUnit
    ) {
      setEstimatedQuantity("");
      setFields({});
      setError("");
    }
    setServiceId(nextId);
  }

  function fillFrom(text: string) {
    const found = understand(text, villages);
    const service = serviceOf(found) ?? selectedService;
    if (serviceOf(found)) handleServiceChange(String(serviceOf(found)!.id));
    if (found.crop) setCrop(found.crop);
    if (found.toolKind) setToolKind(found.toolKind);
    if (found.inDays !== undefined) setPreferredDate(indiaDay(Date.now() + found.inDays * 86_400_000));
    const quantity = quantityOf(found, service, fieldId);
    if (quantity) setEstimatedQuantity(quantity);
    setFilled(true);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setFields({});
    if (!request.farmerId) {
      setError(t("requests.callBackFirst"));
      return;
    }
    const trimmedQty = estimatedQuantity.trim();
    let parsedQuantity: number | undefined;
    if (trimmedQty) {
      const num = Number(trimmedQty);
      if (!/^\d+(?:\.\d+)?$/.test(trimmedQty) || !Number.isFinite(num) || num <= 0 || num > 500) {
        setFields({ estimatedQuantity: "requests.badQuantity" });
        return;
      }
      parsedQuantity = num;
    } else if (isTool) {
      parsedQuantity = 1;
    }
    setBusy(true);
    try {
      const body: Record<string, unknown> = {
        farmerId: request.farmerId,
        serviceId: serviceId || undefined,
        preferredDate,
        requestId: request.id,
      };
      if (isTool) {
        body.toolKind = toolKind;
        body.estimatedQuantity = parsedQuantity;
      } else {
        body.fieldId = fieldId || undefined;
        body.crop = crop || undefined;
        if (parsedQuantity !== undefined) body.estimatedQuantity = parsedQuantity;
      }
      const result = await call<{ id: number; queuePosition: number | null }>("/api/bookings", { body });
      onBooked(result.id, result.queuePosition);
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      setError(err.status === 0 ? t("errors.noConnection") : t(`api.${err.code}`, err.message));
      setFields(err.fields);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-5" noValidate>
      {request.note && <p className="whitespace-pre-line">{request.note}</p>}
      <SpeakButton help={t("speak.bookHelp")} onHeard={fillFrom} />
      {filled && <Notice tone="warn" role="status">{t("speak.check")}</Notice>}
      {error && <Notice tone="bad" role="alert">{error}</Notice>}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-medium">
          <span className="mb-1.5 block">{t("requests.service")}</span>
          <select name="service"
            value={serviceId === "" ? "" : String(serviceId)}
            aria-invalid={Boolean(fields.serviceId)}
            onChange={(e) => handleServiceChange(e.target.value)}
            className={ui.input}
          >
            <option value="">{t("requests.choose")}</option>
            {services.map((svc) => (
              <option key={svc.id} value={svc.id}>
                {(i18n.language === "hi" && svc.nameHi) || svc.name}
              </option>
            ))}
          </select>
          {fields.serviceId && <span className="mt-1 block text-danger">{t(fields.serviceId)}</span>}
        </label>

        <label className="block text-sm font-medium">
          <span className="mb-1.5 block">{t("requests.preferredDate")}</span>
          <input name="preferredDate"
            type="date"
            value={preferredDate}
            aria-invalid={Boolean(fields.preferredDate)}
            onChange={(e) => setPreferredDate(e.target.value)}
            className={ui.input}
          />
          {fields.preferredDate && <span className="mt-1 block text-danger">{t(fields.preferredDate)}</span>}
        </label>

        {isTool ? (
          <label className="block text-sm font-medium">
            <span className="mb-1.5 block">{t("requests.toolKind")}</span>
            <select name="toolKind"
              value={toolKind}
              aria-invalid={Boolean(fields.toolKind)}
              onChange={(e) => setToolKind(e.target.value as "battery_sprayer" | "water_pump")}
              className={ui.input}
            >
              <option value="battery_sprayer">{t("requests.tools.battery_sprayer")}</option>
              <option value="water_pump">{t("requests.tools.water_pump")}</option>
            </select>
            {fields.toolKind && <span className="mt-1 block text-danger">{t(fields.toolKind)}</span>}
          </label>
        ) : (
          <>
            <label className="block text-sm font-medium sm:col-span-2">
              <span className="mb-1.5 block">{t("requests.field")}</span>
              {request.fields.length === 0 ? (
                <p className="font-normal text-muted">
                  {t("requests.noFields")}{" "}
                  <Link href={`/office/farmers/${request.farmerId}`} className="font-semibold text-brand-700 underline">
                    {t("farmers.addField")}
                  </Link>
                </p>
              ) : (
                <select name="fieldId"
                  value={fieldId === "" ? "" : String(fieldId)}
                  aria-invalid={Boolean(fields.fieldId)}
                  onChange={(e) => setFieldId(e.target.value ? Number(e.target.value) : "")}
                  className={ui.input}
                >
                  <option value="">{t("requests.choose")}</option>
                  {request.fields.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label} ({formatAcres(f.areaAcres)} {t("farmers.units.acre")} ·{" "}
                      {villageLabel({ name: f.villageName, nameHi: f.villageNameHi }, i18n.language)})
                    </option>
                  ))}
                </select>
              )}
              {fields.fieldId && <span className="mt-1 block text-danger">{t(fields.fieldId)}</span>}
            </label>

            <label className="block text-sm font-medium">
              <span className="mb-1.5 block">{t("requests.crop")}</span>
              <select name="crop"
                value={crop}
                aria-invalid={Boolean(fields.crop)}
                onChange={(e) => setCrop(e.target.value as "soybean" | "wheat" | "other" | "")}
                className={ui.input}
              >
                <option value="">{t("requests.choose")}</option>
                <option value="soybean">{t("requests.crops.soybean")}</option>
                <option value="wheat">{t("requests.crops.wheat")}</option>
                <option value="other">{t("requests.crops.other")}</option>
              </select>
              {fields.crop && <span className="mt-1 block text-danger">{t(fields.crop)}</span>}
            </label>
          </>
        )}

        <label className="block text-sm font-medium">
          <span className="mb-1.5 block">
            {t("requests.quantity", { unit: t(`khata.unit.${selectedService?.billingUnit ?? "hour"}`) })}
          </span>
          <input name="estimatedQuantity" autoComplete="off"
            type="text"
            inputMode="decimal"
            value={estimatedQuantity}
            aria-invalid={Boolean(fields.estimatedQuantity)}
            onChange={(e) => setEstimatedQuantity(e.target.value)}
            placeholder={selectedService?.billingUnit === "acre" ? undefined : "2"}
            className={ui.input}
          />
          {selectedService?.billingUnit === "acre" && <span className="mt-1 block font-normal text-muted">{t("requests.autoFieldSize")}</span>}
          {fields.estimatedQuantity && <span className="mt-1 block text-danger">{t(fields.estimatedQuantity)}</span>}
        </label>
      </div>

      <div className="flex flex-wrap gap-2 border-t border-line pt-5">
        <button type="submit" disabled={busy} className={ui.primary}>
          {busy ? t("auth.wait") : t("requests.addToQueue")}
        </button>
        <button type="button" className={ui.secondary} onClick={onCancel}>
          {t("farmers.cancel")}
        </button>
      </div>
    </form>
  );
}
