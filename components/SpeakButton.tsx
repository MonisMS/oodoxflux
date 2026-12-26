"use client";
import { Mic, Square } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { ui } from "@/lib/ui";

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
const never = () => () => {};

/** Listens, shows the words, and hands them over when the person stops. Not shown where the browser cannot listen. */
export function SpeakButton({ help, onHeard }: { help: string; onHeard: (text: string) => void }) {
  const { t, i18n } = useTranslation();
  const able = useSyncExternalStore(never, () => Boolean(engine()), () => false);
  const [words, setWords] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  const live = useRef<Recognition | null>(null);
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
      setWords(null);
      if (text) onHeard(text);
      else if (!failed) setProblem(t("speak.nothing"));
    };
    live.current = recognition;
    setProblem("");
    setWords("");
    try {
      recognition.start();
    } catch {
      live.current = null;
      setWords(null);
      setProblem(t("speak.blocked"));
    }
  }
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-3">
        {words === null ? (
          <button type="button" className={ui.secondary} onClick={listen}><Mic aria-hidden className="size-5" /> {t("speak.start")}</button>
        ) : (
          <button type="button" className={`${ui.primary} bg-danger! hover:bg-danger!`} onClick={() => live.current?.stop()}><Square aria-hidden className="size-4 fill-current" /> {t("speak.stop")}</button>
        )}
        <span className="min-w-48 flex-1 text-sm text-muted">{words === null ? help : words || t("speak.listening")}</span>
      </div>
      {problem && <p role="alert" className="text-sm text-danger">{problem}</p>}
    </div>
  );
}
