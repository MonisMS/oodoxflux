"use client";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Segments } from "@/components/kit";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { formatAcres, previewAcres, type AreaUnit } from "@/shared/format";
import type { FieldItem, VillageItem } from "@/shared/schemas/farmers";
import { VillagePicker } from "./VillagePicker";

export function FieldForm({
  farmerId,
  villages,
  defaultVillageId,
  field,
  onSaved,
}: {
  farmerId: number;
  villages: VillageItem[];
  defaultVillageId: number;
  /** Only corrects the size of this one. */
  field?: FieldItem;
  onSaved: (field: FieldItem) => void;
}) {
  const { t } = useTranslation();
  const [label, setLabel] = useState("");
  const [villageId, setVillageId] = useState<number | "">(defaultVillageId);
  const [enteredArea, setEnteredArea] = useState(field ? String(Number(field.enteredArea)) : "");
  const [enteredUnit, setEnteredUnit] = useState<AreaUnit>(field?.enteredUnit ?? "bigha");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});

  const selectedVillage = villages.find((v) => v.id === villageId);
  const acresPreview = previewAcres(enteredArea, enteredUnit, selectedVillage?.acresPerBigha);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setFields({});
    if (!villageId) {
      setFields({ villageId: "farmers.chooseVillage" });
      return;
    }
    setBusy(true);
    try {
      const saved = field
        ? await call<FieldItem>(`/api/farmers/${farmerId}/fields/${field.id}`, { method: "PATCH", body: { enteredArea, enteredUnit } })
        : await call<FieldItem>(`/api/farmers/${farmerId}/fields`, { body: { villageId, label, enteredArea, enteredUnit } });
      setLabel("");
      setEnteredArea("");
      onSaved(saved);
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
      {error && (
        <p role="alert" className="rounded-lg bg-danger-50 p-3 text-sm text-danger">
          {error}
        </p>
      )}
      {!field && <div className="grid gap-4">
        <label className="block text-sm font-medium">
          <span className="mb-1.5 block">{t("farmers.fieldName")}</span>
          <input name="label" autoComplete="off"
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder={t("farmers.fieldNameHint")}
            aria-invalid={Boolean(fields.label)}
            className={ui.input}
          />
          {fields.label && <span className="mt-1 block text-danger">{t(fields.label)}</span>}
        </label>
        <div className="text-sm font-medium">
          <label htmlFor={`field-village-${farmerId}`} className="mb-1.5 block">
            {t("farmers.village")}
          </label>
          <VillagePicker
            id={`field-village-${farmerId}`}
            villages={villages}
            value={villageId}
            onChange={setVillageId}
            invalid={Boolean(fields.villageId)}
          />
          {fields.villageId && <span className="mt-1 block text-danger">{t(fields.villageId)}</span>}
        </div>
      </div>}

      <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
        <label className="block text-sm font-medium">
          <span className="mb-1.5 block">{t("farmers.area")}</span>
          <input name="enteredArea" autoComplete="off"
            type="text"
            inputMode="decimal"
            value={enteredArea}
            onChange={(e) => setEnteredArea(e.target.value)}
            placeholder={enteredUnit === "bigha" ? "12" : "3.3"}
            aria-invalid={Boolean(fields.enteredArea)}
            className={ui.input}
          />
          {fields.enteredArea && <span className="mt-1 block text-danger">{t(fields.enteredArea)}</span>}
        </label>

        <div className="text-sm font-medium">
          <span className="mb-1.5 block">{t("farmers.unit")}</span>
          <Segments
            label={t("farmers.unit")}
            value={enteredUnit}
            items={(["bigha", "acre"] as const).map((unit) => ({ value: unit, label: t(`farmers.units.${unit}`) }))}
            onSelect={setEnteredUnit}
          />
        </div>
      </div>

      {acresPreview && enteredUnit === "bigha" && selectedVillage && (
        <p className="rounded-lg bg-brand-50 p-3 text-sm font-medium text-brand-800" role="status">
          {t("farmers.bighaPreview", {
            entered: enteredArea.trim(),
            acres: acresPreview,
            district: selectedVillage.districtName,
            factor: formatAcres(selectedVillage.acresPerBigha),
          })}
        </p>
      )}
      {acresPreview && enteredUnit === "acre" && (
        <p className="text-sm text-muted" role="status">
          {t("farmers.acrePreview", { acres: acresPreview })}
        </p>
      )}

      <button type="submit" disabled={busy} className={`${ui.primary} justify-self-start`}>
        {busy ? t("auth.wait") : t(field ? "farmers.saveSize" : "farmers.saveField")}
      </button>
    </form>
  );
}
