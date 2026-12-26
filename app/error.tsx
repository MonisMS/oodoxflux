"use client";
import { useTranslation } from "react-i18next";
import { RefreshCw } from "lucide-react";
import { ui } from "@/lib/ui";

export default function PageError({ retry }: { retry: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="mx-auto grid max-w-md justify-items-center gap-4 px-6 py-20 text-center">
      <h1 role="alert">
        {t("design.error")}
      </h1>
      <button type="button" className={ui.primary} onClick={retry}>
        <RefreshCw size={17} aria-hidden />
        {t("design.retry")}
      </button>
    </div>
  );
}
