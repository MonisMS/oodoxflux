"use client";
import { CheckCheck, Clock, CircleAlert, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { When } from "@/components/When";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import type { Message } from "./MessageList";

export function Delivery({
  summary: saved,
}: {
  summary: { sent: number; queued: number; failed: number; latest: string | null };
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: waiting } = useQuery({ queryKey: ["messages"], queryFn: () => call<Message[]>("/api/messages") });
  const summary = { ...saved, queued: waiting?.length ?? saved.queued };
  const [pending, start] = useTransition();
  const states = { sent: CheckCheck, queued: Clock, failed: CircleAlert };
  const total = summary.sent + summary.queued + summary.failed;
  return (
    <section className="grid gap-5">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1>{t("design.outbox")}</h1>
        <button className={ui.secondary} disabled={pending} onClick={() => { void queryClient.invalidateQueries({ queryKey: ["messages"] }); start(() => router.refresh()); }}>
          <RefreshCw size={17} />
          {t(pending ? "auth.wait" : "design.refresh")}
        </button>
      </header>
      <dl aria-live="polite" className="grid grid-cols-3 gap-2 sm:gap-3">
        {(["sent", "queued", "failed"] as const).map((key) => {
          const Icon = states[key];
          return (
            <div key={key} className={ui.card + " grid content-between gap-3 p-3 sm:p-5"}>
              <dt className="flex flex-wrap items-center gap-x-2 text-sm sm:text-base">
                <Icon size={20} />
                {t("design." + key)}
              </dt>
              <dd className="text-3xl font-bold">{summary[key]}</dd>
              <dd aria-hidden className="h-2 overflow-hidden rounded-full bg-line">
                <div
                  className={"h-full " + (key === "sent" ? "bg-brand-600" : key === "queued" ? "bg-gold" : "bg-danger")}
                  style={{ width: (100 * summary[key]) / (total || 1) + "%" }}
                />
              </dd>
            </div>
          );
        })}
      </dl>
      {summary.latest && (
        <p>
          {t("design.latest")} · <When at={summary.latest} />
        </p>
      )}
    </section>
  );
}
