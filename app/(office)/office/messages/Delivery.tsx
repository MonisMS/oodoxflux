"use client";
import { RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PageHeader, Stats } from "@/components/kit";
import { When } from "@/components/When";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { useUrlTab } from "@/lib/useUrlTab";
import { TABS, type Message, type Tab } from "./MessageList";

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
  const [tab, setTab] = useUrlTab<Tab>("show", TABS, "queued");
  const [pending, start] = useTransition();
  return (
    <>
      <PageHeader
        title={t("design.outbox")}
        note={summary.latest && <>{t("design.latest")}: <When at={summary.latest} /></>}
        actions={
          <button type="button" className={ui.secondary} disabled={pending} onClick={() => { void queryClient.invalidateQueries({ queryKey: ["messages"] }); start(() => router.refresh()); }}>
            <RefreshCw size={17} aria-hidden />
            {t(pending ? "auth.wait" : "design.refresh")}
          </button>
        }
      />
      <div aria-live="polite">
        <Stats
          items={[
            { label: t("design.queued"), value: summary.queued, active: tab === "queued", onSelect: () => setTab("queued") },
            { label: t("design.failed"), value: summary.failed, active: tab === "failed", onSelect: () => setTab("failed"), tone: summary.failed > 0 ? "bad" : "neutral" },
            { label: t("design.sent"), value: summary.sent, active: tab === "sent", onSelect: () => setTab("sent") },
          ]}
        />
      </div>
    </>
  );
}
