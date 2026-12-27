"use client";

import { Check, ChevronDown, MessageCircle, RotateCw, Search, Smartphone } from "lucide-react";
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
import { RowMenu } from "@/components/RowMenu";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { RemindersButton } from "@/components/RemindersButton";

export type Message = { id: number; phone: string; body: string; sms: string; template: string; farmerId: number | null; recipientName: string | null; urgent: boolean; /** When it was sent, on the sent list. */ at?: string | null };
type By = "whatsapp" | "sms";
export type Tab = "queued" | "sent" | "failed";
export const TABS: Tab[] = ["queued", "sent", "failed"];

/** The first line without "Namaste, name ji", which every message has. */
const gist = (body: string) => body.split("\n")[0]!.replace(/^.{0,80}? जी, /, "");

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
  const [openId, setOpenId] = useState<number | null>(null);
  const [kind, setKind] = useState("");
  const messages = useQuery({
    queryKey: ["messages", tab],
    queryFn: () => call<Message[]>(`/api/messages${tab === "queued" ? "" : `?status=${tab}`}`),
    refetchInterval: 30_000,
  });
  // A link can show one farmer's messages: ?find=<mobile number>.
  const find = useSearchParams().get("find") ?? "";
  const words = find.trim().toLowerCase();
  const found = words ? messages.data?.filter((message) => message.phone.includes(words) || message.recipientName?.toLowerCase().includes(words)) : messages.data;
  const kindText = (template: string) => t(`messages.kind.${template}`, { defaultValue: t("messages.kind.other") });
  // Kinds with the same name are one choice, and a kind that has run out no longer filters.
  const kinds = [...new Set((found ?? []).map((message) => kindText(message.template)))];
  const only = kinds.includes(kind) ? kind : "";
  const shown = only ? found?.filter((message) => kindText(message.template) === only) : found;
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
      <Section title={t(`design.${tab}`)}>
        <div className="grid gap-3">
          <div className="flex flex-wrap gap-2">
          <div className="relative w-full sm:w-72">
            <Search aria-hidden size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" name="find" autoComplete="off" aria-label={t("messages.find")} placeholder={t("messages.find")} value={find} onChange={(event) => search(event.target.value)} className="h-10 bg-surface pl-9 pointer-coarse:h-11" />
          </div>
          {kinds.length > 1 && (
            <select name="kind" aria-label={t("messages.kindLabel")} className={`${ui.input} w-full! text-sm sm:w-60!`} value={only} onChange={(event) => { setKind(event.target.value); setConfirmId(null); }}>
              <option value="">{t("messages.allKinds")} ({found!.length})</option>
              {kinds.map((each) => <option key={each} value={each}>{each} ({found!.filter((message) => kindText(message.template) === each).length})</option>)}
            </select>
          )}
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
            <Paged key={`${words}:${only}`} rows={shown}>{(page) => (
              <ul className="divide-y divide-line border-y border-line">
                {page.map((message) => {
                  const isOpen = openId === message.id;
                  return (
                  <li key={message.id} className="grid gap-y-2 py-3">
                    <div className="grid items-center gap-x-6 gap-y-2 lg:grid-cols-[minmax(0,1fr)_auto]">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
                          {message.recipientName && (message.farmerId
                            ? <Link href={`/office/farmers/${message.farmerId}`} className="font-semibold text-ink hover:underline">{message.recipientName}</Link>
                            : <span className="font-semibold text-ink">{message.recipientName}</span>)}
                          <a href={`tel:+91${message.phone}`} className="hover:underline">{message.phone}</a>
                          <Badge>{kindText(message.template)}</Badge>
                          {message.urgent && tab === "queued" && <Badge tone="bad">{t("messages.urgent")}</Badge>}
                          {message.at && <When at={message.at} />}
                        </p>
                        <button type="button" aria-expanded={isOpen} aria-label={t("messages.read", { name: message.recipientName ?? message.phone })} className="mt-0.5 flex w-full items-center gap-2 text-left text-sm hover:text-brand-700 pointer-coarse:min-h-11" onClick={() => setOpenId(isOpen ? null : message.id)}>
                          <span className="truncate">{gist(message.body)}</span>
                          <ChevronDown aria-hidden size={16} className={`shrink-0 text-muted ${isOpen ? "rotate-180" : ""}`} />
                        </button>
                      </div>
                      {tab === "failed" && (
                        <button type="button" className={`${ui.ghost} justify-self-start`} disabled={retry.isPending} onClick={() => retry.mutate(message.id)}><RotateCw aria-hidden size={16} /> {t("messages.retry")}</button>
                      )}
                      {tab === "queued" && <div className="flex items-center gap-1.5">
                        <button type="button" className={ui.ghost} disabled={open.isPending || sent.isPending}
                          onClick={() => openMessage(message.id, "whatsapp")}><MessageCircle aria-hidden size={16} /> {t("messages.open")}</button>
                        <RowMenu label={t("requests.more", { name: message.recipientName ?? message.phone })} disabled={open.isPending || sent.isPending}>
                          <DropdownMenuItem className="pointer-coarse:min-h-11" onSelect={() => openMessage(message.id, "sms")}><Smartphone aria-hidden /> {t("messages.openSms")}</DropdownMenuItem>
                          <DropdownMenuItem className="pointer-coarse:min-h-11" onSelect={() => { sent.reset(); setConfirmId(message.id); }}><Check aria-hidden /> {t("messages.mark")}</DropdownMenuItem>
                        </RowMenu>
                      </div>}
                    </div>
                    {isOpen && (
                      <div className="max-w-2xl rounded-lg bg-canvas px-4 py-3">
                        <p className="whitespace-pre-wrap break-words">{message.body}</p>
                        {tab === "queued" && <details className="mt-2 border-t border-line pt-1 text-sm text-muted">
                          <summary className="w-fit cursor-pointer py-1.5 pointer-coarse:py-3 font-medium">{t("messages.smsText", { count: smsCount(message.sms) })}</summary>
                          <p className="whitespace-pre-wrap break-words pb-1">{message.sms}</p>
                        </details>}
                      </div>
                    )}
                    {confirmId === message.id && (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 lg:justify-end">
                        <p className="font-medium">{t("messages.confirm")}</p>
                        <div className="flex flex-wrap gap-2">
                          {(["whatsapp", "sms"] as const).map((by) => (
                            <button type="button" key={by} className={ui.primary} disabled={sent.isPending} onClick={() => sent.mutate({ id: message.id, by })}>
                              {t(`messages.sentBy.${by}`)}
                            </button>
                          ))}
                          <button type="button" className={ui.plain} disabled={sent.isPending} onClick={() => setConfirmId(null)}>
                            {t("messages.cancel")}
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                  );
                })}
              </ul>
            )}</Paged>
          )}
        </div>
      </Section>
      <RemindersButton />
    </>
  );
}
