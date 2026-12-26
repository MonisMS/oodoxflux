"use client";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import { Languages } from "lucide-react";
import { ui } from "@/lib/ui";

export function LanguageToggle() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  async function change() {
    const next = i18n.language === "hi" ? "en" : "hi";
    document.cookie = `lang=${next}; path=/; max-age=31536000; samesite=lax`;
    document.documentElement.lang = next;
    await i18n.changeLanguage(next);
    // Without signal this would load the saved page again, in the old language.
    if (navigator.onLine) router.refresh();
  }
  return (
    <button type="button" className={ui.secondary} onClick={change}>
      <Languages size={18} aria-hidden /> {t("app.otherLanguage")}
    </button>
  );
}
