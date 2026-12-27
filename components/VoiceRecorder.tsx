"use client";
import { Mic, Square } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { SoundBars } from "./SoundBars";
import { ui } from "@/lib/ui";

const TYPES = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];
/** Five minutes at this quality is about 1.2 MB. The server takes 4.5 MB. */
const LONGEST = 5 * 60;
const BITS = 32_000;
const never = () => () => {};
const canRecord = () => typeof MediaRecorder !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);

/** Records with the microphone and hands over a sound file. Not shown where the browser cannot record. */
export function VoiceRecorder({ label, look = ui.secondary, disabled, onRecorded }: { label: string; look?: string; disabled?: boolean; onRecorded: (file: File) => void }) {
  const { t } = useTranslation();
  const able = useSyncExternalStore(never, canRecord, () => false);
  const [seconds, setSeconds] = useState<number | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [problem, setProblem] = useState("");
  const live = useRef<MediaRecorder | null>(null);
  const gone = useRef(false);
  const release = () => live.current?.stream.getTracks().forEach((track) => track.stop());
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      release();
    };
  }, []);
  const running = seconds !== null;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setSeconds((n) => (n === null ? null : n + 1)), 1000);
    const limit = setTimeout(() => live.current?.stop(), LONGEST * 1000);
    return () => {
      clearInterval(timer);
      clearTimeout(limit);
    };
  }, [running]);
  if (!able) return null;

  async function record() {
    setProblem("");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      setProblem(t(error instanceof DOMException && error.name === "NotFoundError" ? "record.none" : "record.blocked"));
      return;
    }
    // The person left this page while the browser was asking.
    if (gone.current) return stream.getTracks().forEach((track) => track.stop());
    const mimeType = TYPES.find((type) => MediaRecorder.isTypeSupported(type));
    const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: BITS });
    const parts: Blob[] = [];
    recorder.ondataavailable = (event) => void (event.data.size > 0 && parts.push(event.data));
    recorder.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      if (gone.current) return;
      setSeconds(null);
      setStream(null);
      const type = recorder.mimeType.split(";")[0]!;
      const file = new File(parts, `voice-note.${type.split("/")[1] ?? "webm"}`, { type });
      if (file.size > 0) onRecorded(file);
      else setProblem(t("record.empty"));
    };
    live.current = recorder;
    recorder.start(1000);
    setStream(stream);
    setSeconds(0);
  }
  return (
    <span className="inline-grid gap-1">
      {running ? (
        <button type="button" className={`${ui.primary} bg-danger! hover:bg-danger!`} onClick={() => live.current?.stop()}>
          <Square aria-hidden className="size-4 fill-current" /> {t("record.stop")} {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
          <SoundBars stream={stream} />
        </button>
      ) : (
        <button type="button" className={look} disabled={disabled} onClick={() => void record()}><Mic aria-hidden className="size-5" /> {label}</button>
      )}
      {problem && <span role="alert" className="text-sm text-danger">{problem}</span>}
    </span>
  );
}
