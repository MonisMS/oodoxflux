"use client";
import { ArrowLeft } from "lucide-react";
import { useTranslation } from "react-i18next";
import { quiet } from "./LanguageToggle";

/** Back to the demo buttons, for showing the app. A full load, so the farmer's page does not stay open behind it. */
export function DemoBack() {
  const { t } = useTranslation();
  return <a href="/login" className={quiet}><ArrowLeft size={16} aria-hidden /> {t("auth.demoBack")}</a>;
}
