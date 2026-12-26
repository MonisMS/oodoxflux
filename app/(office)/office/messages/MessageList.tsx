"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { smsCount, smsLink } from "@/shared/sms";
import { RemindersButton } from "@/components/RemindersButton";

export type Message = { id: number; phone: string; body: string; sms: string };
type By = "whatsapp" | "sms";

export function MessageList() {
  const { t } = useTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const messages = useQuery({
    queryKey: ["messages"],
    queryFn: () => call<Message[]>("/api/messages"),
    refetchInterval: 30_000,
  });
  const open = useMutation({
    mutationFn: async ({ id }: { id: number; by: By }) => {
      // Recheck the balance or return before handing a message to WhatsApp.
      const fresh = await messages.refetch({ throwOnError: true });
      return fresh.data?.find((row) => row.id === id) ?? null;
    },
    onSuccess: (message, { by }) => {
      if (!message) return;
      const iphone = /iPhone|iPad/.test(navigator.userAgent);
      window.location.assign(by === "sms" ? smsLink(message.phone, message.sms, iphone) : `https://wa.me/91${message.phone}?text=${encodeURIComponent(message.body)}`);
    },
  });
  const sent = useMutation({
    mutationFn: ({ id, by }: { id: number; by: By }) => call(`/api/messages/${id}/sent?by=${by}`, { method: "POST" }),
    onSuccess: async () => {
      setConfirmId(null);
      await queryClient.invalidateQueries({ queryKey: ["messages"] });
      router.refresh();
    },
  });
  return (
    <section className="space-y-4">
      <h2 className="text-xl font-bold">{t("design.queued")}</h2>
      <RemindersButton />
      <p className="text-sm text-muted">{t("messages.smsHelp")}</p>
      {messages.isPending && <p role="status">{t("auth.wait")}</p>}
      {messages.isError && <div role="alert">
        <p>{t("messages.loadError")}</p>
        <button className={ui.secondary} onClick={() => void messages.refetch()}>{t("messages.retry")}</button>
      </div>}
      {messages.data?.length === 0 && <p>{t("messages.empty")}</p>}
      {sent.isError && <p role="alert">{t("messages.saveError")}</p>}
      {open.isSuccess && !open.data && <p role="status">{t("messages.noLongerPending")}</p>}
      {messages.data?.map((message) => (
        <article key={message.id} className={`${ui.card} space-y-3 p-4`}>
          <p className="font-semibold">{message.phone}</p>
          <p className="whitespace-pre-wrap break-words">{message.body}</p>
          <details className="rounded-xl bg-canvas px-3">
            <summary className="min-h-11 py-2.5 text-sm font-medium">{t("messages.smsText", { count: smsCount(message.sms) })}</summary>
            <p className="whitespace-pre-wrap break-words pb-3">{message.sms}</p>
          </details>
          <div className="flex flex-wrap gap-3">
            <button className={ui.secondary} disabled={open.isPending || sent.isPending}
              onClick={() => open.mutate({ id: message.id, by: "whatsapp" })}>
              {t("messages.open")}
            </button>
            <button className={ui.secondary} disabled={open.isPending || sent.isPending}
              onClick={() => open.mutate({ id: message.id, by: "sms" })}>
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
        </article>
      ))}
    </section>
  );
}
