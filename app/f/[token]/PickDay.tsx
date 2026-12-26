"use client";
import { useTranslation } from "react-i18next";
import { Segments } from "@/components/kit";
import { ui } from "@/lib/ui";
import { dateText, fromIndia, indiaDay } from "@/shared/dates";

/** The next three days in one tap, or any other day from the calendar. */
export function PickDay({ label, name, today, last, value, invalid, onChange }: {
  label: string; name: string; today: string; last?: string; value: string; invalid: boolean; onChange: (day: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const [first, second, third] = [0, 1, 2].map((after) => indiaDay(fromIndia(today, 12).getTime() + after * 86_400_000)) as [string, string, string];
  return (
    <div className="grid gap-2">
      <span className="font-medium">{label}</span>
      <Segments label={label} value={value || null} onSelect={onChange}
        items={[{ value: first, label: t("ask.today") }, { value: second, label: t("ask.tomorrow") }, { value: third, label: dateText(fromIndia(third, 12), i18n.language) }]} />
      <label className="block text-sm">{t("ask.anotherDay")}
        <input type="date" name={name} min={today} max={last} value={value} aria-invalid={invalid} className={`${ui.input} mt-1`} onChange={(event) => onChange(event.target.value)} />
      </label>
    </div>
  );
}
