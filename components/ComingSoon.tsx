"use client";
import { useTranslation } from "react-i18next";
import { ui } from "@/lib/ui";

/** Holds the place of a screen until its owner builds it. */
export function ComingSoon({ title, builder }: { title: string; builder: string }) {
  const { t } = useTranslation();
  return (
    <section className={`${ui.card} p-6`}>
      <h1 className="text-2xl font-bold">{t(title)}</h1>
      <p className="mt-2 text-muted">
        {t("soon")} ({builder})
      </p>
    </section>
  );
}
