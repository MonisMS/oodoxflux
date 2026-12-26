"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";

type Message = { id: number; phone: string; body: string };

export function MessageList() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const reminders = useMutation({
    mutationFn: () => call<{ queued: number }>("/api/messages/reminders", { method: "POST" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["messages"] }),
  });
  const messages = useQuery({
    queryKey: ["messages"],
    queryFn: () => call<Message[]>("/api/messages"),
    refetchInterval: 30_000,
  });
  const open = useMutation({
    mutationFn: async (id: number) => {
      // Recheck the balance or return before handing a message to WhatsApp.
      const fresh = await messages.refetch({ throwOnError: true });
      return fresh.data?.find((row) => row.id === id) ?? null;
    },
    onSuccess: (message) => {
      if (message) window.location.assign(`https://wa.me/91${message.phone}?text=${encodeURIComponent(message.body)}`);
    },
  });
  const sent = useMutation({
    mutationFn: (id: number) => call(`/api/messages/${id}/sent`, { method: "POST" }),
    onSuccess: async () => {
      setConfirmId(null);
      await queryClient.invalidateQueries({ queryKey: ["messages"] });
    },
  });
  return (
    <section className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{t("menu.messages")}</h1>
        <button className={ui.primary} disabled={reminders.isPending} onClick={() => reminders.mutate()}>
          {t("messages.remind")}
        </button>
      </header>
      {reminders.isSuccess && <p role="status">{t("messages.queued", { count: reminders.data.queued })}</p>}
      {reminders.isError && <p role="alert">{t("messages.reminderError")}</p>}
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
          <div className="flex flex-wrap gap-3">
            <button className={ui.secondary} disabled={open.isPending || sent.isPending}
              onClick={() => open.mutate(message.id)}>
              {t("messages.open")}
            </button>
            <button className={ui.secondary} disabled={sent.isPending}
              onClick={() => { sent.reset(); setConfirmId(message.id); }}>{t("messages.mark")}</button>
          </div>
          {confirmId === message.id && <div className="space-y-3">
            <p>{t("messages.confirm")}</p>
            <div className="flex gap-3">
              <button className={ui.primary} disabled={sent.isPending} onClick={() => sent.mutate(message.id)}>
                {t("messages.yes")}
              </button>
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
