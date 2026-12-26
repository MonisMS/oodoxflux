"use client";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { call } from "@/lib/api-client";

/** How many money requests wait for this person. Nothing shows when there are none, or without signal. */
export function AccountsWaiting() {
  const { t } = useTranslation();
  const { data } = useQuery({ queryKey: ["accounts", "waiting"], queryFn: () => call<{ count: number }>("/api/accounts/waiting"), refetchInterval: 30_000, retry: false });
  if (!data?.count) return null;
  return (
    <span className="ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-gold-50 px-1.5 text-xs font-bold text-gold-700">
      <span aria-hidden>{data.count}</span>
      <span className="sr-only">{t("accounts.waiting", { count: data.count })}</span>
    </span>
  );
}
