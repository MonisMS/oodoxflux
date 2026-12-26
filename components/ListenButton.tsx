"use client";
import { Square, Volume2 } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { ui } from "@/lib/ui";

const never = () => () => {};

/** Reads the lines aloud with the phone's own voice, for people who do not read easily. */
export function ListenButton({ lines }: { lines: string[] }) {
  const { t, i18n } = useTranslation();
  const able = useSyncExternalStore(never, () => "speechSynthesis" in window, () => false);
  const [talking, setTalking] = useState(false);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    if (!("speechSynthesis" in window)) return;
    // Asking once makes the browser load its list of voices.
    window.speechSynthesis.getVoices();
    return () => window.speechSynthesis.cancel();
  }, []);
  if (!able) return null;

  function start() {
    const speech = window.speechSynthesis;
    const language = i18n.language === "hi" ? "hi" : "en";
    const voices = speech.getVoices();
    const own = voices.filter((voice) => voice.lang.toLowerCase().startsWith(language));
    setProblem("");
    if (voices.length > 0 && own.length === 0) return setProblem(t("listen.noVoice"));
    speech.cancel();
    setTalking(true);
    // One line at a time: some phones cut off a long text.
    lines.forEach((line, i) => {
      const words = new SpeechSynthesisUtterance(line);
      words.lang = `${language}-IN`;
      const voice = own.find(({ lang }) => lang.toLowerCase().endsWith("in")) ?? own[0];
      if (voice) words.voice = voice;
      words.rate = 0.9;
      if (i === lines.length - 1) words.onend = () => setTalking(false);
      words.onerror = ({ error }) => {
        setTalking(false);
        if (error === "canceled" || error === "interrupted") return;
        speech.cancel();
        setProblem(t("listen.noVoice"));
      };
      speech.speak(words);
    });
  }
  return (
    <div className="grid gap-2">
      <button type="button" className={`${ui.secondary} min-h-12`} onClick={() => { if (talking) { window.speechSynthesis.cancel(); setTalking(false); } else start(); }}>
        {talking ? <><Square aria-hidden className="size-4 fill-current" /> {t("listen.stop")}</> : <><Volume2 aria-hidden className="size-5" /> {t("listen.start")}</>}
      </button>
      {problem && <p role="alert" className="text-sm text-danger">{problem}</p>}
    </div>
  );
}
