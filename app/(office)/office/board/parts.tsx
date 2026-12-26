"use client";
import { useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Notice } from "@/components/kit";
import { call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import { Problem, useErrorText } from "../khata/parts";

/** Two staff can look at the board together: it reads itself again this often. */
export const REFRESH = 5_000;
export const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Takes the one booking that a link opened out of the address, so a refresh does not open it again. */
export function forgetBooking() {
  const query = new URLSearchParams(window.location.search);
  if (!query.has("booking")) return;
  query.delete("booking");
  query.delete("day");
  window.history.replaceState(null, "", query.size ? `?${query}` : window.location.pathname);
}

/** A link opened the list at one farmer: says so, and brings the others back. */
export function OnlyOne({ name }: { name: string }) {
  const { t } = useTranslation();
  return <Notice tone="info" role="status">{t("board.queue.onlyOne", { name })} <button type="button" className="min-h-8 font-semibold underline underline-offset-2 pointer-coarse:min-h-11" onClick={forgetBooking}>{t("board.queue.showAll")}</button></Notice>;
}

/** The Hindi name when the reader uses Hindi and there is one. */
export function useName() {
  const { i18n } = useTranslation();
  return (name: string | null, nameHi: string | null) => (i18n.language === "hi" && nameHi) || name || "";
}

/** Runs one change, then reads the board and the queue again. */
export function useBoardAction() {
  const errorText = useErrorText();
  const queries = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  async function run<T = unknown>(work: () => Promise<T>, onResult?: (value: T) => void): Promise<boolean> {
    setBusy(true);
    setProblem("");
    try {
      const value = await work();
      onResult?.(value);
      return true;
    } catch (error) {
      setProblem(errorText(error));
      return false;
    } finally {
      // After a refusal too: someone else has probably just changed something.
      void queries.invalidateQueries({ queryKey: ["board"] });
      setBusy(false);
    }
  }
  return { busy, problem, setProblem, run };
}

/** Moving someone up and cancelling both need a written reason. */
export function ReasonForm({ help, button, path, body, onDone, onClose }: {
  help: string; button: string; path: string; body?: Record<string, unknown>; onDone: (result?: unknown) => void; onClose: () => void;
}) {
  const { t } = useTranslation();
  const { busy, problem, setProblem, run } = useBoardAction();
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = String(new FormData(event.currentTarget).get("reason")).trim();
    if (reason.length < 5) return setProblem(t("board.reasonNeeded"));
    let answer: unknown;
    if (await run(() => call(path, { body: { ...body, reason } }), (value) => { answer = value; })) onDone(answer);
  }
  return (
    <form className="grid gap-4" noValidate onSubmit={(event) => void send(event)}>
      <p className="text-muted">{help}</p>
      <label className="grid gap-1.5 text-sm font-medium">
        {t("board.reason")}
        <input name="reason" className={ui.input} maxLength={300} autoComplete="off" />
      </label>
      <Problem text={problem} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={ui.primary} disabled={busy}>{busy ? t("auth.wait") : button}</button>
        <button type="button" className={ui.secondary} disabled={busy} onClick={onClose}>{t("jobs.farmer.cancel")}</button>
      </div>
    </form>
  );
}
