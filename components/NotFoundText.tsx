"use client";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { ui } from "@/lib/ui";
import { LanguageToggle } from "./LanguageToggle";
import { Logo } from "./Logo";

export function NotFoundText({ what, phone }: { what: "page" | "link"; phone?: string }) {
  const { t } = useTranslation();
  return (
    <main className="mx-auto grid max-w-md gap-4 p-6">
      <div className="flex items-center justify-between gap-3"><Logo /><LanguageToggle /></div>
      <h1 className="text-2xl font-bold">{t(`notFound.${what}`)}</h1>
      <p>{t(`notFound.${what}Help`)}</p>
      {what === "link" && phone && <a className={ui.primary} href={`tel:${phone}`}>{t("notFound.call")}</a>}
      {what === "page" && <Link className={ui.primary} href="/">{t("notFound.home")}</Link>}
    </main>
  );
}
