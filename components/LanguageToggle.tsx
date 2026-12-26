"use client";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import { Languages } from "lucide-react";

/** A plain text button for the edge of the screen. */
export const quiet =
  "inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-muted hover:bg-ink/5 hover:text-ink disabled:opacity-55 pointer-coarse:min-h-11";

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
    <button type="button" className={quiet} onClick={change}>
      <Languages size={16} aria-hidden /> {t("app.otherLanguage")}
    </button>
  );
}
