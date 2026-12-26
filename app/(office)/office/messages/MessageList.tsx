"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { smsCount, smsLink } from "@/shared/sms";
import { Empty, Notice, Section, Paged } from "@/components/kit";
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
    <>
      <Section title={t("design.queued")} note={t("messages.smsHelp")}>
        <div className="grid gap-3">
          {messages.isPending && <p role="status" className="text-muted">{t("auth.wait")}</p>}
          {messages.isError && (
            <Notice tone="bad" role="alert">
              {t("messages.loadError")}
              <button type="button" className={ui.secondary} onClick={() => void messages.refetch()}>{t("messages.retry")}</button>
            </Notice>
          )}
          {sent.isError && <Notice tone="bad" role="alert">{t("messages.saveError")}</Notice>}
          {open.isSuccess && !open.data && <Notice role="status">{t("messages.noLongerPending")}</Notice>}
          {messages.data?.length === 0 && <Empty>{t("messages.empty")}</Empty>}
          {messages.data && messages.data.length > 0 && (
            <Paged rows={messages.data} size={6}>{(page) => (
              <ul className="divide-y divide-line border-y border-line">
                {page.map((message) => (
                  <li key={message.id} className="grid gap-x-8 gap-y-2 py-4 lg:grid-cols-[minmax(0,1fr)_auto]">
                    <div className="max-w-2xl">
                      <p className="text-sm text-muted">{message.phone}</p>
                      <p className="mt-0.5 whitespace-pre-wrap break-words">{message.body}</p>
                      <details className="mt-1 text-sm text-muted">
                        <summary className="w-fit cursor-pointer py-1.5 pointer-coarse:py-3 font-medium">{t("messages.smsText", { count: smsCount(message.sms) })}</summary>
                        <p className="whitespace-pre-wrap break-words pb-1">{message.sms}</p>
                      </details>
                    </div>
                    <div className="flex flex-wrap items-center gap-1 self-start">
                      <button type="button" className={ui.secondary} disabled={open.isPending || sent.isPending}
                        onClick={() => open.mutate({ id: message.id, by: "whatsapp" })}>
                        {t("messages.open")}
                      </button>
                      <button type="button" className={ui.secondary} disabled={open.isPending || sent.isPending}
                        onClick={() => open.mutate({ id: message.id, by: "sms" })}>
                        {t("messages.openSms")}
                      </button>
                      <button type="button" className={ui.ghost} disabled={sent.isPending}
                        onClick={() => { sent.reset(); setConfirmId(message.id); }}>{t("messages.mark")}</button>
                    </div>
                    {confirmId === message.id && (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 lg:col-span-2 lg:justify-end">
                        <p className="font-medium">{t("messages.confirm")}</p>
                        <div className="flex flex-wrap gap-2">
                          {(["whatsapp", "sms"] as const).map((by) => (
                            <button type="button" key={by} className={ui.primary} disabled={sent.isPending} onClick={() => sent.mutate({ id: message.id, by })}>
                              {t(`messages.sentBy.${by}`)}
                            </button>
                          ))}
                          <button type="button" className={ui.secondary} disabled={sent.isPending} onClick={() => setConfirmId(null)}>
                            {t("messages.cancel")}
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}</Paged>
          )}
        </div>
      </Section>
      <RemindersButton />
    </>
  );
}
