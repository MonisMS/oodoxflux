"use client";
import { useMemo, useState } from "react";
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
  allowAll = false,
  allLabel,
  invalid = false,
}: {
  villages: VillageItem[];
  value: number | "";
  onChange: (villageId: number | "") => void;
  id?: string;
  allowAll?: boolean;
  allLabel?: string;
  invalid?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const [filter, setFilter] = useState("");

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return villages;
    return villages.filter(
      (v) =>
        v.name.toLowerCase().includes(q) ||
        (v.nameHi ?? "").toLowerCase().includes(q) ||
        v.districtName.toLowerCase().includes(q) ||
        v.id === value,
    );
  }, [villages, filter, value]);

  return (
    <div className="space-y-2">
      {villages.length > 8 && (
        <input
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder={t("farmers.searchVillage")}
          className={`${ui.input} min-h-10 text-sm`}
          aria-label={t("farmers.searchVillage")}
        />
      )}
      <select
        id={id}
        value={value === "" ? "" : String(value)}
        aria-invalid={invalid}
        onChange={(e) => onChange(e.target.value ? Number(e.target.value) : "")}
        className={ui.input}
      >
        <option value="">{allowAll ? (allLabel ?? t("farmers.allVillages")) : t("farmers.chooseVillage")}</option>
        {visible.map((v) => (
          <option key={v.id} value={v.id}>
            {villageLabel(v, i18n.language)} — {v.districtName}
          </option>
        ))}
      </select>
    </div>
  );
}
