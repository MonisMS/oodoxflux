"use client";

import { Search } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useUrlTab } from "@/lib/useUrlTab";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { smsCount, smsLink } from "@/shared/sms";
import { Badge, Empty, Notice, Section, Paged } from "@/components/kit";
import { When } from "@/components/When";
import { Input } from "@/components/ui/input";
import { RemindersButton } from "@/components/RemindersButton";

export type Message = { id: number; phone: string; body: string; sms: string; template: string; farmerId: number | null; recipientName: string | null; urgent: boolean; /** When it was sent, on the sent list. */ at?: string | null };
type By = "whatsapp" | "sms";
export type Tab = "queued" | "sent" | "failed";
export const TABS: Tab[] = ["queued", "sent", "failed"];

/** The cards above choose the list. Each list starts fresh. */
export function MessageList() {
  const [tab] = useUrlTab<Tab>("show", TABS, "queued");
  return <OneList key={tab} tab={tab} />;
}

function OneList({ tab }: { tab: Tab }) {
  const { t } = useTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const messages = useQuery({
    queryKey: ["messages", tab],
    queryFn: () => call<Message[]>(`/api/messages${tab === "queued" ? "" : `?status=${tab}`}`),
    refetchInterval: 30_000,
  });
  // A link can show one farmer's messages: ?find=<mobile number>.
  const find = useSearchParams().get("find") ?? "";
  const words = find.trim().toLowerCase();
  const shown = words ? messages.data?.filter((message) => message.phone.includes(words) || message.recipientName?.toLowerCase().includes(words)) : messages.data;
  function search(text: string) {
    setConfirmId(null);
    open.reset();
    sent.reset();
    retry.reset();
    const query = new URLSearchParams(window.location.search);
    if (text) query.set("find", text);
    else query.delete("find");
    window.history.replaceState(null, "", query.size ? `?${query}` : window.location.pathname);
  }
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
      // Back from WhatsApp or SMS, the next question is whether it went.
      setConfirmId(message.id);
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
  const emptyText = t(tab === "queued" ? "messages.empty" : tab === "sent" ? "messages.emptySent" : "messages.emptyFailed");
  return (
    <>
      <Section title={t(`design.${tab}`)} note={tab === "queued" ? t("messages.smsHelp") : undefined}>
        <div className="grid gap-3">
          <div className="relative w-full sm:w-72">
            <Search aria-hidden size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" name="find" autoComplete="off" aria-label={t("messages.find")} placeholder={t("messages.find")} value={find} onChange={(event) => search(event.target.value)} className="h-10 bg-surface pl-9 pointer-coarse:h-11" />
          </div>
          {messages.isPending && <p role="status" className="text-muted">{t("auth.wait")}</p>}
          {messages.isError && (
            <Notice tone="bad" role="alert">
              {t("messages.loadError")}
              <button type="button" className={ui.secondary} onClick={() => void messages.refetch()}>{t("messages.retry")}</button>
            </Notice>
          )}
          {open.isError && !messages.isError && <Notice tone="bad" role="alert">{t("messages.loadError")}</Notice>}
          {sent.isError && <Notice tone="bad" role="alert">{t("messages.saveError")}</Notice>}
          {retry.isError && <Notice tone="bad" role="alert">{t("messages.retryError")}</Notice>}
          {open.isSuccess && !open.data && <Notice role="status">{t("messages.noLongerPending")}</Notice>}
          {shown?.length === 0 && <Empty>{words ? t("messages.noMatch") : emptyText}</Empty>}
          {shown && shown.length > 0 && (
            <Paged key={words} rows={shown} size={6}>{(page) => (
              <ul className="divide-y divide-line border-y border-line">
                {page.map((message) => (
                  <li key={message.id} className="grid gap-x-8 gap-y-2 py-4 lg:grid-cols-[minmax(0,1fr)_auto]">
                    <div className="max-w-2xl">
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
                        {message.recipientName && (message.farmerId
                          ? <Link href={`/office/farmers/${message.farmerId}`} className="font-medium text-ink hover:underline">{message.recipientName}</Link>
                          : <span className="font-medium text-ink">{message.recipientName}</span>)}
                        <a href={`tel:+91${message.phone}`} className="hover:underline">{message.phone}</a>
                        {message.at && <span>· <When at={message.at} /></span>}
                        {message.urgent && tab === "queued" && <Badge tone="bad">{t("messages.urgent")}</Badge>}
                      </p>
                      <p className="mt-0.5 whitespace-pre-wrap break-words">{message.body}</p>
                      {tab === "queued" && <details className="mt-1 text-sm text-muted">
                        <summary className="w-fit cursor-pointer py-1.5 pointer-coarse:py-3 font-medium">{t("messages.smsText", { count: smsCount(message.sms) })}</summary>
                        <p className="whitespace-pre-wrap break-words pb-1">{message.sms}</p>
                      </details>}
                    </div>
                    {tab === "failed" && (
                      <button type="button" className={`${ui.secondary} self-start`} disabled={retry.isPending} onClick={() => retry.mutate(message.id)}>{t("messages.retry")}</button>
                    )}
                    {tab === "queued" && <div className="flex flex-wrap items-center gap-1 self-start max-sm:w-full max-sm:gap-1.5 max-sm:*:flex-auto max-sm:*:px-2!">
                      <button type="button" className={ui.secondary} disabled={open.isPending || sent.isPending}
                        onClick={() => openMessage(message.id, "whatsapp")}>
                        {t("messages.open")}
                      </button>
                      <button type="button" className={ui.secondary} disabled={open.isPending || sent.isPending}
                        onClick={() => openMessage(message.id, "sms")}>
                        {t("messages.openSms")}
                      </button>
                      <button type="button" className={ui.ghost} disabled={sent.isPending}
                        onClick={() => { sent.reset(); setConfirmId(message.id); }}>{t("messages.mark")}</button>
                    </div>}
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
