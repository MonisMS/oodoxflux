"use client";
import { Phone } from "lucide-react";
import { createContext, useContext } from "react";
import { useTranslation } from "react-i18next";
import { ui } from "@/lib/ui";

const Office = createContext<string | null>(null);
/** The office's number, for every screen of an operator or a farmer. */
export const OfficePhone = Office.Provider;
/** Nothing shows when the office has not set its number. */
export function CallOffice() {
  const { t } = useTranslation();
  const phone = useContext(Office);
  return phone && <a href={`tel:${phone}`} className={`${ui.secondary} min-h-[3.25rem]! py-2 text-[1.0625rem]! whitespace-normal! lg:justify-self-start`}><Phone aria-hidden className="size-5" /> {t("jobs.callOffice")}</a>;
}
