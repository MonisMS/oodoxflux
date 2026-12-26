"use client";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { formatAcres, previewAcres, type AreaUnit } from "@/shared/format";
import type { FieldItem, VillageItem } from "@/shared/schemas/farmers";
import { VillagePicker } from "./VillagePicker";

export function FieldForm({
  farmerId,
  villages,
  defaultVillageId,
  onCreated,
}: {
  farmerId: number;
  villages: VillageItem[];
  defaultVillageId: number;
  onCreated: (field: FieldItem) => void;
}) {
  const { t } = useTranslation();
  const [label, setLabel] = useState("");
  const [villageId, setVillageId] = useState<number | "">(defaultVillageId);
  const [enteredArea, setEnteredArea] = useState("");
  const [enteredUnit, setEnteredUnit] = useState<AreaUnit>("bigha");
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
      const created = await call<FieldItem>(`/api/farmers/${farmerId}/fields`, {
        body: { villageId, label, enteredArea, enteredUnit },
      });
      setLabel("");
      setEnteredArea("");
      onCreated(created);
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      setError(err.status === 0 ? t("errors.noConnection") : t(`api.${err.code}`, err.message));
      setFields(err.fields);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className={`${ui.card} space-y-4 p-4`} noValidate>
      <h3 className="text-lg font-semibold">{t("farmers.addField")}</h3>
      {error && (
        <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger">
          {error}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-medium">
          <span className="mb-1 block">{t("farmers.fieldName")}</span>
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder={t("farmers.fieldNameHint")}
            aria-invalid={Boolean(fields.label)}
            className={ui.input}
          />
          {fields.label && <span className="mt-1 block text-xs text-danger">{t(fields.label)}</span>}
        </label>
        <div className="text-sm font-medium">
          <label htmlFor={`field-village-${farmerId}`} className="mb-1 block">
            {t("farmers.village")}
          </label>
          <VillagePicker
            id={`field-village-${farmerId}`}
            villages={villages}
            value={villageId}
            onChange={setVillageId}
            invalid={Boolean(fields.villageId)}
          />
          {fields.villageId && <span className="mt-1 block text-xs text-danger">{t(fields.villageId)}</span>}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
        <label className="block text-sm font-medium">
          <span className="mb-1 block">{t("farmers.area")}</span>
          <input
            type="text"
            inputMode="decimal"
            value={enteredArea}
            onChange={(e) => setEnteredArea(e.target.value)}
            placeholder={enteredUnit === "bigha" ? "12" : "3.3"}
            aria-invalid={Boolean(fields.enteredArea)}
            className={ui.input}
          />
          {fields.enteredArea && <span className="mt-1 block text-xs text-danger">{t(fields.enteredArea)}</span>}
        </label>

        <fieldset className="text-sm font-medium">
          <legend className="mb-1 block">{t("farmers.unit")}</legend>
          <div className="flex gap-2">
            {(["bigha", "acre"] as const).map((unit) => (
              <button
                key={unit}
                type="button"
                onClick={() => setEnteredUnit(unit)}
                aria-pressed={enteredUnit === unit}
                className={
                  enteredUnit === unit
                    ? `${ui.primary} min-w-24`
                    : `${ui.secondary} min-h-12 min-w-24`
                }
              >
                {t(`farmers.units.${unit}`)}
              </button>
            ))}
          </div>
        </fieldset>
      </div>

      {acresPreview && enteredUnit === "bigha" && selectedVillage && (
        <p className="rounded-xl bg-brand-50 p-3 text-sm font-medium text-brand-800" role="status">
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

      <button type="submit" disabled={busy} className={ui.primary}>
        {busy ? t("auth.wait") : t("farmers.saveField")}
      </button>
    </form>
  );
}
