"use client";
import { useTranslation } from "react-i18next";
import { RefreshCw } from "lucide-react";
import { ui } from "@/lib/ui";

export default function PageError({ retry }: { retry: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="mx-auto grid max-w-md gap-4 p-6 text-center">
      <h1 role="alert" className="text-xl font-bold">
        {t("design.error")}
      </h1>
      <button type="button" className={ui.primary} onClick={retry}>
        <RefreshCw size={18} />
        {t("design.retry")}
      </button>
    </div>
  );
}
