"use client";
import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Field } from "@/components/Field";
import { When } from "@/components/When";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { useAction } from "@/lib/use-action";
import type { Share } from "@/shared/schemas/business";

/** Makes, copies and switches off links that show these numbers without a login. */
export function SharePanel() {
  const { t } = useTranslation();
  const shares = useQuery({ queryKey: ["shares"], queryFn: () => call<Share[]>("/api/shares") });
  const { busy, problem, run, errorOf } = useAction("shares");
  const [copied, setCopied] = useState("");
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const days = new FormData(event.currentTarget).get("days");
    void run(() => call("/api/shares", { body: { days } }));
  };
  return (
    <section className={`${ui.card} p-4 sm:p-6`}>
      <h2 className="text-lg font-bold">{t("business.share.title")}</h2>
      <p className="text-sm text-muted">{t("business.share.help")}</p>
      <form className="mt-3 flex flex-wrap items-end gap-3" onSubmit={submit}>
        <Field label={t("business.share.days")} error={errorOf("days")}>
          <select name="days" className={ui.input} defaultValue="7">{[1, 7, 30].map((days) => <option key={days} value={days}>{t("tools.days", { count: days })}</option>)}</select>
        </Field>
        <button type="submit" className={ui.primary} disabled={busy}>{busy ? t("auth.wait") : t("business.share.make")}</button>
      </form>
      {(problem || shares.isError) && <p role="alert" className="mt-3 rounded-xl bg-danger-50 p-3 text-sm text-danger">{problem || t("api.SERVER_ERROR")}</p>}
      <ul className="mt-3 divide-y divide-line">
        {shares.data?.map((share) => (
          <li key={share.token} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <span className="min-w-0">
              <a className="block truncate font-medium underline" href={share.url} target="_blank" rel="noreferrer">{share.url}</a>
              <span className="text-sm text-muted">{t("business.share.until")} <When at={share.expiresAt} /></span>
            </span>
            <span className="flex flex-wrap gap-2">
              <button
                type="button"
                className={ui.secondary}
                onClick={() => {
                  if (!navigator.clipboard?.writeText) {
                    setCopied("");
                    return;
                  }
                  void navigator.clipboard.writeText(share.url).then(() => setCopied(share.token), () => setCopied(""));
                }}
              >
                {copied === share.token ? t("business.share.copied") : t("business.share.copy")}
              </button>
              <a className={ui.secondary} href={`https://wa.me/?text=${encodeURIComponent(share.url)}`} target="_blank" rel="noreferrer">WhatsApp</a>
              <button type="button" className={ui.secondary} disabled={busy} onClick={() => void run(() => call(`/api/shares/${share.token}`, { method: "DELETE" }))}>{t("business.share.stop")}</button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
