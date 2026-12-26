"use client";
import { CheckCheck, Clock, CircleAlert, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { When } from "@/components/When";
import { ui } from "@/lib/ui";

export function Delivery({
  summary,
}: {
  summary: { sent: number; queued: number; failed: number; latest: string | null };
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const [pending, start] = useTransition();
  const states = { sent: CheckCheck, queued: Clock, failed: CircleAlert };
  const total = summary.sent + summary.queued + summary.failed;
  return (
    <section className="grid gap-5">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1>{t("design.outbox")}</h1>
        <button className={ui.secondary} disabled={pending} onClick={() => start(() => router.refresh())}>
          <RefreshCw size={17} />
          {t(pending ? "auth.wait" : "design.refresh")}
        </button>
      </header>
      <dl aria-live="polite" className="grid gap-3 sm:grid-cols-3">
        {(["sent", "queued", "failed"] as const).map((key) => {
          const Icon = states[key];
          return (
            <div key={key} className={ui.card + " grid gap-3 p-5"}>
              <dt className="flex items-center gap-2">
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
      {!total && <p>{t("design.none")}</p>}
    </section>
  );
}
