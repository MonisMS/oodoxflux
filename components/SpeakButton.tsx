"use client";
import { LoaderCircle, Mic, Square } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { SoundBars } from "@/components/SoundBars";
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
/** On a phone the browser's own speech recognition loses the microphone when the page opens it too. */
const canShare = () => matchMedia("(pointer: fine)").matches && Boolean(navigator.mediaDevices?.getUserMedia);
const never = () => () => {};
/** The speech service takes 30 seconds at most. */
const LONGEST = 28_000;

/**
 * Follows how loud the microphone is, so that nobody pays for silence: it ends a recording when the speaker has
 * stopped, and tells whether anyone spoke. Speech is what stands out from the sound around it, so a running engine does not count.
 */
function follow(stream: MediaStream, onQuiet: () => void) {
  let context: AudioContext;
  try {
    context = new AudioContext();
  } catch {
    return { spoke: () => true, end: () => {} };
  }
  void context.resume();
  const meter = context.createAnalyser();
  meter.fftSize = 2048;
  context.createMediaStreamSource(stream).connect(meter);
  const wave = new Float32Array(meter.fftSize);
  const recent: number[] = [];
  let loudest = 0;
  let spoken = 0;
  let quiet = 0;
  let measured = false;
  const timer = setInterval(() => {
    if (context.state !== "running") return;
    measured = true;
    meter.getFloatTimeDomainData(wave);
    const level = Math.sqrt(wave.reduce((sum, value) => sum + value * value, 0) / wave.length);
    loudest = Math.max(loudest, level);
    // The quietest moment of the last 4 seconds is the sound around the speaker.
    recent.push(level);
    if (recent.length > 40) recent.shift();
    if (level > Math.max(Math.min(...recent) * 2.5, 0.01)) {
      spoken += 1;
      quiet = 0;
    } else quiet += 1;
    // Half a second of speech, then 2.5 seconds without. Or 8 seconds in which nobody said a word.
    if ((spoken >= 5 && quiet >= 25) || (loudest < 0.01 && quiet >= 80)) onQuiet();
  }, 100);
  return {
    // Only true silence is thrown away. Anything that may be speech is sent.
    spoke: () => !measured || loudest >= 0.01,
    end: () => {
      clearInterval(timer);
      void context.close();
    },
  };
}

/**
 * Listens and hands over the parts of the form that were said. With `listenAt` the server writes down the recording.
 * Without it the browser listens by itself. Not shown where neither can be done.
 */
export function SpeakButton({ help, name, villages, listenAt, big = false, onHeard }: {
  help: string;
  /** What the button says before it listens. */
  name?: string;
  villages: Parameters<typeof understand>[1];
  listenAt?: string | undefined;
  /** For the farmer's own page: one large round button. */
  big?: boolean;
  onHeard: (heard: Listened) => void;
}) {
  const { t, i18n } = useTranslation();
  // When the server cannot listen, such as with no credit left, the browser takes over for the next try.
  const [down, setDown] = useState(false);
  const able = useSyncExternalStore(never, () => (listenAt && canRecord() && !(down && engine()) ? "server" : engine() ? "browser" : null), () => null);
  const [state, setState] = useState<"ready" | "listening" | "thinking">("ready");
  const [words, setWords] = useState("");
  const [problem, setProblem] = useState("");
  const [sound, setSound] = useState<MediaStream | null>(null);
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (state !== "listening") return;
    const timer = setInterval(() => setSeconds((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [state]);
  const live = useRef<{ stop: () => void; abort: () => void } | null>(null);
  useEffect(() => () => live.current?.abort(), []);
  if (!able) return null;

  function listen() {
    const recognition = new (engine()!)();
    let text = "";
    let failed = false;
    let over = false;
    let bars: MediaStream | null = null;
    const release = () => {
      over = true;
      bars?.getTracks().forEach((track) => track.stop());
      setSound(null);
    };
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
      release();
      setState("ready");
      if (text) onHeard({ heard: text.slice(0, 500), ...understand(text, villages) });
      else if (!failed) setProblem(t("speak.nothing"));
    };
    live.current = recognition;
    setState("listening");
    try {
      recognition.start();
      // Only for the bars. Without it the recognition still works.
      if (canShare())
        navigator.mediaDevices.getUserMedia({ audio: true }).then((stream) => {
          bars = stream;
          if (over) release();
          else setSound(stream);
        }, () => {});
    } catch {
      // Another page or tab may hold the microphone.
      release();
      live.current = null;
      setState("ready");
      setProblem(t("speak.blocked"));
    }
  }

  async function record() {
    setState("listening");
    let stream: MediaStream;
    let gone = false;
    live.current = { stop: () => {}, abort: () => { gone = true; } };
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true, echoCancellation: true, autoGainControl: true } });
    } catch {
      live.current = null;
      setState("ready");
      return setProblem(t("speak.blocked"));
    }
    const release = () => stream.getTracks().forEach((track) => track.stop());
    if (gone) return release();
    setSound(stream);
    // Small enough for a weak signal: 30 seconds are about 100 KB.
    const recorder = new MediaRecorder(stream, { audioBitsPerSecond: 24_000 });
    const parts: Blob[] = [];
    const stop = () => recorder.state !== "inactive" && recorder.stop();
    const timer = setTimeout(stop, LONGEST);
    const ear = follow(stream, stop);
    recorder.ondataavailable = (event) => parts.push(event.data);
    recorder.onstop = async () => {
      clearTimeout(timer);
      const spoke = ear.spoke();
      ear.end();
      release();
      setSound(null);
      live.current = null;
      if (gone) return;
      if (!spoke) {
        setState("ready");
        return setProblem(t("speak.nothing"));
      }
      setState("thinking");
      try {
        const heard = await call<Listened>(listenAt!, { body: new Blob(parts, { type: recorder.mimeType || "audio/webm" }), timeout: 60_000 });
        if (!gone) onHeard(heard);
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        if (error.code === "LISTEN_FAILED" || error.code === "LISTEN_OFF") setDown(true);
        setProblem(error.status === 0 ? t("errors.noConnection") : t(`api.${error.code}`, error.message));
      } finally {
        setState("ready");
      }
    };
    live.current = {
      stop,
      abort: () => { gone = true; stop(); },
    };
    recorder.start();
  }

  function press() {
    if (state === "listening") return live.current?.stop();
    setProblem("");
    setWords("");
    setSeconds(0);
    if (able === "server") void record();
    else listen();
  }
  const label = state === "ready" && name ? name : t(state === "ready" ? "speak.start" : state === "listening" ? "speak.stop" : "speak.thinking");
  const line = state === "ready" ? help : state === "thinking" ? t("speak.wait") : words || t(big ? "speak.tapStop" : "speak.listening");
  const Icon = state === "ready" ? Mic : state === "listening" ? Square : LoaderCircle;
  return (
    <div className={`grid gap-1.5 ${big ? "justify-items-center gap-3 text-center" : "justify-items-start sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center sm:gap-x-3"}`}>
      {big ? (
        <>
          {/* One button throughout, so it keeps the keyboard's place when it turns into the end of the bar. */}
          <div className={state === "listening" ? "flex w-full max-w-sm items-center gap-3 rounded-full bg-brand-800 p-2 pl-5 text-white ring-8 ring-brand-100" : ""}>
            {state === "listening" && (
              <>
                <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-[#ff6b57] motion-safe:animate-pulse" />
                <span aria-hidden className="w-9 shrink-0 text-left font-semibold tabular-nums">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span>
                <SoundBars stream={sound} className="h-12 flex-1 justify-center" />
              </>
            )}
            <button type="button" onClick={press} disabled={state === "thinking"} aria-label={label}
              className={`grid shrink-0 place-items-center rounded-full text-white ${state === "listening" ? "size-16 bg-danger" : "size-24 bg-brand-600 ring-8 ring-brand-100 hover:bg-brand-700"}`}>
              <Icon aria-hidden size={state === "listening" ? 24 : 40} className={state === "listening" ? "fill-current" : state === "thinking" ? "animate-spin" : ""} />
            </button>
          </div>
          <p className="mt-2 text-lg font-semibold">{t(state === "ready" ? "speak.tap" : state === "listening" ? "speak.recording" : "speak.thinking")}</p>
        </>
      ) : (
        <button type="button" className={state === "listening" ? ui.danger : ui.secondary} onClick={press} disabled={state === "thinking"}>
          <Icon aria-hidden size={state === "listening" ? 14 : 17} className={state === "listening" ? "fill-current" : state === "thinking" ? "animate-spin" : ""} /> {label}
          {state === "listening" && <SoundBars stream={sound} />}
        </button>
      )}
      <p aria-live="polite" className={big ? (words && state === "listening" ? "text-lg" : "text-muted") : `text-sm ${words && state === "listening" ? "" : "text-muted"}`}>{line}</p>
      {problem && <p role="alert" className={`text-sm text-danger ${big ? "" : "sm:col-span-2"}`}>{problem}</p>}
    </div>
  );
}
