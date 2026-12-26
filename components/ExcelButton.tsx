"use client";
import { FileSpreadsheet } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ui } from "@/lib/ui";

/** Downloads the numbers as a file that Excel opens. */
export function ExcelButton({ href }: { href: string }) {
  const { t } = useTranslation();
  return <a href={href} download className={`${ui.secondary} justify-self-start`}><FileSpreadsheet aria-hidden className="size-5" /> {t("excel.download")}</a>;
}
