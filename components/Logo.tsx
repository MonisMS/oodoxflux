"use client";
import { useTranslation } from "react-i18next";

export function Logo() {
  const { t } = useTranslation();
  return (
    <span className="flex items-center gap-2">
      <svg viewBox="0 0 40 44" aria-hidden="true" className="size-9 shrink-0" fill="none">
        <path d="M17.5 12.6C9.8 13.6 4 19.8 4 27.4 4 35.5 10.9 42 19.6 42 28.4 42 36 35.5 36 27.4c0-7-4.6-12.6-11-14.4" stroke="#1f3d1f" strokeWidth="3" strokeLinecap="round" />
        <path d="M20.5 14c0-4.5.8-8 2.8-11" stroke="#386b35" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M23 6.5c1.6-4.4 6.8-6.2 12-5-1.3 4.9-6.7 7.4-12 5Z" fill="#4f9a3a" />
        <path d="M21.4 9.3c-3-3.7-7.6-4.4-11.2-2.8 2 4 6.9 5.3 11.2 2.8Z" fill="#78b94f" />
      </svg>
      <span className="text-lg font-bold leading-tight text-brand-800">{t("app.name")}</span>
    </span>
  );
}
