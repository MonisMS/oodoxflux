"use client";
import { useTranslation } from "react-i18next";
import { PageHeader } from "@/components/kit";

/** Holds the place of a screen until its owner builds it. */
export function ComingSoon({ title, builder }: { title: string; builder: string }) {
  const { t } = useTranslation();
  return <PageHeader title={t(title)} note={`${t("soon")} (${builder})`} />;
}
