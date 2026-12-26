"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { smsCount, smsLink } from "@/shared/sms";
import { RemindersButton } from "@/components/RemindersButton";

export type Message = { id: number; phone: string; body: string; sms: string; template: string; recipientName: string | null; urgent: boolean };
type By = "whatsapp" | "sms";
type Tab = "queued" | "sent" | "failed";

export function MessageList() {
  const { t } = useTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>("queued");
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const messages = useQuery({
    queryKey: ["messages", tab],
    queryFn: () => call<Message[]>(`/api/messages${tab === "queued" ? "" : `?status=${tab}`}`),
    refetchInterval: 30_000,
  });
  const open = useMutation({
    mutationFn: async ({ id }: { id: number; by: By; isIOS: boolean; opensTab: boolean; popup: Window | null }) => {
      // Recheck the balance or return before handing a message to WhatsApp.
      const fresh = await messages.refetch({ throwOnError: true });
      return fresh.data?.find((row) => row.id === id) ?? null;
    },
    onSuccess: (message, { by, isIOS, opensTab, popup }) => {
      if (!message) {
        popup?.close();
        return;
      }
      const url = by === "sms" ? smsLink(message.phone, message.sms, isIOS) : `https://wa.me/91${message.phone}?text=${encodeURIComponent(message.body)}`;
      if (opensTab) {
        if (popup && !popup.closed) popup.location.replace(url);
        else window.open(url, "_blank", "noopener,noreferrer");
      } else {
        window.location.assign(url);
      }
    },
    onError: (_error, { popup }) => {
      popup?.close();
    },
  });
  const openMessage = (id: number, by: By) => {
    const ua = navigator.userAgent;
    const isIOS = /iPhone|iPad/.test(ua) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(ua));
    const isMobile = isIOS || /Android/i.test(ua);
    const opensTab = by === "whatsapp" && !isMobile;
    // Open the tab synchronously during the click gesture so desktop browsers do not block it as a popup.
    const popup = opensTab ? window.open("", "_blank") : null;
    if (popup) popup.opener = null;
    open.mutate({ id, by, isIOS, opensTab, popup });
  };
  const sent = useMutation({
    mutationFn: ({ id, by }: { id: number; by: By }) => call(`/api/messages/${id}/sent?by=${by}`, { method: "POST" }),
    onSuccess: async () => {
      setConfirmId(null);
      await queryClient.invalidateQueries({ queryKey: ["messages"] });
      router.refresh();
    },
  });
  const retry = useMutation({
    mutationFn: (id: number) => call(`/api/messages/${id}/retry`, { method: "POST" }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["messages"] });
      router.refresh();
    },
  });
  const heading = tab === "queued" ? t("design.queued") : tab === "sent" ? t("design.sent") : t("design.failed");
  const emptyText = t(tab === "queued" ? "messages.empty" : tab === "sent" ? "messages.emptySent" : "messages.emptyFailed");
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">{heading}</h2>
        <div className="flex gap-2" role="tablist">
          {(["queued", "sent", "failed"] as const).map((status) => (
            <button
              key={status}
              type="button"
              role="tab"
              aria-selected={tab === status}
              onClick={() => {
                setTab(status);
                setConfirmId(null);
                open.reset();
                sent.reset();
                retry.reset();
              }}
              className={`min-h-10 rounded-xl border px-3 text-sm font-medium ${tab === status ? "border-brand-600 bg-brand-100 text-brand-800" : "border-line bg-surface"}`}
            >
              {t(`messages.tab.${status}`)}
            </button>
          ))}
        </div>
      </div>
      {tab === "queued" && <RemindersButton />}
      {tab === "queued" && <p className="text-sm text-muted">{t("messages.smsHelp")}</p>}
      {messages.isPending && <p role="status">{t("auth.wait")}</p>}
      {messages.isError && <div role="alert">
        <p>{t("messages.loadError")}</p>
        <button className={ui.secondary} onClick={() => void messages.refetch()}>{t("messages.retry")}</button>
      </div>}
      {messages.data?.length === 0 && <p>{emptyText}</p>}
      {open.isError && <p role="alert">{t("messages.loadError")}</p>}
      {sent.isError && <p role="alert">{t("messages.saveError")}</p>}
      {retry.isError && <p role="alert">{t("messages.retryError")}</p>}
      {open.isSuccess && !open.data && <p role="status">{t("messages.noLongerPending")}</p>}
      {messages.data?.map((message) => (
        <article key={message.id} className={`${ui.card} space-y-3 p-4 ${message.urgent ? "border-l-4 border-l-danger" : ""}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold">
              {message.recipientName ? `${message.recipientName} · ` : ""}{message.phone}
            </p>
            {message.urgent && (
              <span className="rounded-full bg-danger-50 px-3 py-1 text-xs font-semibold text-danger">
                {t("messages.urgent")}
              </span>
            )}
          </div>
          <p className="whitespace-pre-wrap break-words">{message.body}</p>
          {tab === "queued" && (
            <>
              <details className="rounded-xl bg-canvas px-3">
                <summary className="min-h-11 py-2.5 text-sm font-medium">{t("messages.smsText", { count: smsCount(message.sms) })}</summary>
                <p className="whitespace-pre-wrap break-words pb-3">{message.sms}</p>
              </details>
              <div className="flex flex-wrap gap-3">
                <button className={ui.secondary} disabled={open.isPending || sent.isPending}
                  onClick={() => openMessage(message.id, "whatsapp")}>
                  {t("messages.open")}
                </button>
                <button className={ui.secondary} disabled={open.isPending || sent.isPending}
                  onClick={() => openMessage(message.id, "sms")}>
                  {t("messages.openSms")}
                </button>
                <button className={ui.secondary} disabled={sent.isPending}
                  onClick={() => { sent.reset(); setConfirmId(message.id); }}>{t("messages.mark")}</button>
              </div>
              {confirmId === message.id && <div className="space-y-3">
                <p>{t("messages.confirm")}</p>
                <div className="flex flex-wrap gap-3">
                  {(["whatsapp", "sms"] as const).map((by) => (
                    <button key={by} className={ui.primary} disabled={sent.isPending} onClick={() => sent.mutate({ id: message.id, by })}>
                      {t(`messages.sentBy.${by}`)}
                    </button>
                  ))}
                  <button className={ui.secondary} disabled={sent.isPending} onClick={() => setConfirmId(null)}>
                    {t("messages.cancel")}
                  </button>
                </div>
              </div>}
            </>
          )}
          {tab === "failed" && (
            <button type="button" className={ui.secondary} disabled={retry.isPending} onClick={() => retry.mutate(message.id)}>
              {t("messages.retry")}
            </button>
          )}
        </article>
      ))}
    </section>
  );
}
