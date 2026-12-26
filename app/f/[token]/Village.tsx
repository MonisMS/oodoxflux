"use client";
import { useTranslation } from "react-i18next";

export function Village({ name, nameHi }: { name: string; nameHi: string | null }) {
  const { i18n } = useTranslation();
  return (i18n.language === "hi" && nameHi) || name;
}
