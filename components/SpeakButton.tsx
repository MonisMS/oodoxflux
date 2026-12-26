"use client";
import { LoaderCircle, Mic, Square } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";
import type { Listened } from "@/shared/schemas/desk";
import { understand } from "@/shared/spoken";

// The browser's own speech recognition. Not in TypeScript's list yet, so only what is used is described here.
type Heard = { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> };
type Recognition = {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((event: Heard) => void) | null; onerror: ((event: { error: string }) => void) | null; onend: (() => void) | null;
  start: () => void; stop: () => void; abort: () => void;
};
const engine = () => {
  const all = window as unknown as Record<string, (new () => Recognition) | undefined>;
  return all.SpeechRecognition ?? all.webkitSpeechRecognition;
};
const canRecord = () => typeof MediaRecorder !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);
const never = () => () => {};
const LONGEST = 60_000;

/**
 * Listens and hands over the parts of the form that were said. With `listenAt` the server writes down the recording.
 * Without it the browser listens by itself. Not shown where neither can be done.
 */
export function SpeakButton({ help, villages, listenAt, big = false, onHeard }: {
  help: string;
  villages: Parameters<typeof understand>[1];
  listenAt?: string | undefined;
  /** For the farmer's own page: one large round button. */
  big?: boolean;
  onHeard: (heard: Listened) => void;
}) {
  const { t, i18n } = useTranslation();
  const able = useSyncExternalStore(never, () => (listenAt && canRecord() ? "server" : engine() ? "browser" : null), () => null);
  const [state, setState] = useState<"ready" | "listening" | "thinking">("ready");
  const [words, setWords] = useState("");
  const [problem, setProblem] = useState("");
  const live = useRef<{ stop: () => void; abort: () => void } | null>(null);
  useEffect(() => () => live.current?.abort(), []);
  if (!able) return null;

  function listen() {
    const recognition = new (engine()!)();
    let text = "";
    let failed = false;
    recognition.lang = i18n.language === "hi" ? "hi-IN" : "en-IN";
    recognition.interimResults = true;
    recognition.continuous = true;
    recognition.onresult = (event) => {
      text = Array.from(event.results, (result) => result[0]!.transcript).join(" ").replace(/\s+/g, " ").trim();
      setWords(text);
    };
    recognition.onerror = (event) => {
      failed = true;
      if (event.error === "aborted") return;
      setProblem(t(event.error === "not-allowed" || event.error === "service-not-allowed" ? "speak.blocked" : event.error === "network" ? "errors.noConnection" : "speak.nothing"));
    };
    recognition.onend = () => {
      live.current = null;
      setState("ready");
      if (text) onHeard({ heard: text.slice(0, 500), ...understand(text, villages) });
      else if (!failed) setProblem(t("speak.nothing"));
    };
    live.current = recognition;
    setState("listening");
    recognition.start();
  }

  async function record() {
    setState("listening");
    let stream: MediaStream;
    let gone = false;
    live.current = { stop: () => {}, abort: () => { gone = true; } };
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      live.current = null;
      setState("ready");
      return setProblem(t("speak.blocked"));
    }
    const release = () => stream.getTracks().forEach((track) => track.stop());
    if (gone) return release();
    // Small enough for a weak signal: a minute is about 200 KB.
    const recorder = new MediaRecorder(stream, { audioBitsPerSecond: 24_000 });
    const parts: Blob[] = [];
    const timer = setTimeout(() => recorder.state !== "inactive" && recorder.stop(), LONGEST);
    recorder.ondataavailable = (event) => parts.push(event.data);
    recorder.onstop = async () => {
      clearTimeout(timer);
      release();
      live.current = null;
      if (gone) return;
      setState("thinking");
      try {
        const heard = await call<Listened>(listenAt!, { body: new Blob(parts, { type: recorder.mimeType || "audio/webm" }), timeout: 60_000 });
        if (!gone) onHeard(heard);
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        setProblem(error.status === 0 ? t("errors.noConnection") : t(`api.${error.code}`, error.message));
      } finally {
        setState("ready");
      }
    };
    live.current = {
      stop: () => recorder.state !== "inactive" && recorder.stop(),
      abort: () => { gone = true; if (recorder.state !== "inactive") recorder.stop(); },
    };
    recorder.start();
  }

  function press() {
    if (state === "listening") return live.current?.stop();
    setProblem("");
    setWords("");
    if (able === "server") void record();
    else listen();
  }
  const label = t(state === "ready" ? "speak.start" : state === "listening" ? "speak.stop" : "speak.thinking");
  const line = state === "ready" ? help : state === "thinking" ? t("speak.wait") : words || t("speak.listening");
  const Icon = state === "ready" ? Mic : state === "listening" ? Square : LoaderCircle;
  return (
    <div className={`grid gap-1.5 ${big ? "justify-items-center gap-3 text-center" : "justify-items-start"}`}>
      {big ? (
        <>
          <button type="button" onClick={press} disabled={state === "thinking"} aria-label={label}
            className={`grid size-24 place-items-center rounded-full text-white ${state === "listening" ? "bg-danger ring-8 ring-danger/20 motion-safe:animate-pulse" : "bg-brand-600 ring-8 ring-brand-100 hover:bg-brand-700"}`}>
            <Icon aria-hidden size={state === "listening" ? 30 : 40} className={state === "listening" ? "fill-current" : state === "thinking" ? "animate-spin" : ""} />
          </button>
          <p className="mt-2 text-lg font-semibold">{state === "ready" ? t("speak.tap") : label}</p>
        </>
      ) : (
        <button type="button" className={state === "listening" ? ui.danger : ui.secondary} onClick={press} disabled={state === "thinking"}>
          <Icon aria-hidden size={state === "listening" ? 14 : 17} className={state === "listening" ? "fill-current" : state === "thinking" ? "animate-spin" : ""} /> {label}
        </button>
      )}
      <p aria-live="polite" className={big ? (words && state === "listening" ? "text-lg" : "text-muted") : `text-sm ${words && state === "listening" ? "" : "text-muted"}`}>{line}</p>
      {problem && <p role="alert" className="text-sm text-danger">{problem}</p>}
    </div>
  );
}
