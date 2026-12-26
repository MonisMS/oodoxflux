"use client";
import { useTranslation } from "react-i18next";
import { ui } from "@/lib/ui";
import type { VillageItem } from "@/shared/schemas/farmers";

export function villageLabel(village: Pick<VillageItem, "name" | "nameHi">, language: string): string {
  return (language === "hi" && village.nameHi) || village.name;
}

export function VillagePicker({
  villages,
  value,
  onChange,
  id,
  label,
  allowAll = false,
  allLabel,
  invalid = false,
}: {
  villages: VillageItem[];
  value: number | "";
  onChange: (villageId: number | "") => void;
  id?: string;
  /** When no visible label points to it. */
  label?: string;
  allowAll?: boolean;
  allLabel?: string;
  invalid?: boolean;
}) {
  const { t, i18n } = useTranslation();
  return (
      <select name="choice"
        id={id}
        aria-label={label}
        value={value === "" ? "" : String(value)}
        aria-invalid={invalid}
        onChange={(e) => onChange(e.target.value ? Number(e.target.value) : "")}
        className={ui.input}
      >
        <option value="">{allowAll ? (allLabel ?? t("farmers.allVillages")) : t("farmers.chooseVillage")}</option>
        {villages.map((v) => (
          <option key={v.id} value={v.id}>
            {villageLabel(v, i18n.language)}, {v.districtName}
          </option>
        ))}
      </select>
  );
}
