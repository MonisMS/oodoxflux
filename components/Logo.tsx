"use client";
import Link from "next/link";
import { useTranslation } from "react-i18next";

/** Three leaves over ploughed rows. */
export function LogoMark({ className = "size-9" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={`shrink-0 ${className}`} fill="none">
      <rect width="32" height="32" rx="7" fill="#5f8f3b" />
      <path d="M0 24c5-3.6 10.300-5.200 16-5.200S27 20.400 32 24v1a7 7 0 0 1-7 7H7a7 7 0 0 1-7-7Z" fill="#446f29" />
      <path d="M16 4.500c3 3.100 3 7.400 0 10.700-3-3.300-3-7.600 0-10.700ZM6.800 9.800c4.500.1 7.600 2.700 8 7-4.700.1-7.700-2.600-8-7ZM25.200 9.800c-4.500.1-7.600 2.700-8 7 4.700.1 7.700-2.600 8-7Z" fill="#fff" />
      <path d="M16 14v6M2 25.500C6.500 22 11 20.300 16 20.300s9.500 1.700 14 5.200M9 31c1.300-4.500 3.600-8 7-10.500 3.400 2.500 5.700 6 7 10.500" stroke="#fff" strokeWidth="1.500" strokeLinecap="round" />
    </svg>
  );
}

/** With href the mark and the name together are one link. */
export function Logo({ href, onClick }: { href?: string; onClick?: () => void }) {
  const { t } = useTranslation();
  const look = "flex items-center gap-2.5";
  const inside = (
    <>
      <LogoMark />
      <span translate="no" className="font-serif text-[1.0625rem] leading-tight font-semibold tracking-tight">{t("app.name")}</span>
    </>
  );
  return href ? <Link href={href} onClick={onClick} className={`${look} min-h-11 rounded-lg`}>{inside}</Link> : <span className={look}>{inside}</span>;
}
