"use client";
import { Footprints } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { acresInside, distance, type Spot } from "@/lib/geo";
import { ui } from "@/lib/ui";
import { Problem } from "../../parts";

/** Readings less sure than this are left out: under trees or near walls they jump about. */
const SURE = 20;
const STEP = 4;
/** Ending further than this from the start means a side of the field was not walked. */
const OPEN_GAP = 30;
const never = () => () => {};

/** The operator walks once around the field with the phone, and GPS gives the acres. Needs no internet. */
export function MeasureField({ onMeasured }: { onMeasured: (acres: string) => void }) {
  const { t } = useTranslation();
  const able = useSyncExternalStore(never, () => "geolocation" in navigator, () => false);
  const [spots, setSpots] = useState<Spot[] | null>(null);
  const [off, setOff] = useState<number | null>(null);
  const [problem, setProblem] = useState("");
  const [done, setDone] = useState("");
  const stop = useRef(() => {});
  useEffect(() => () => stop.current(), []);
  if (!able) return null;

  function start() {
    setProblem("");
    setDone("");
    setOff(null);
    setSpots([]);
    const watch = navigator.geolocation.watchPosition(
      ({ coords }) => {
        setOff(Math.round(coords.accuracy));
        if (coords.accuracy > SURE) return;
        const spot = { lat: coords.latitude, lon: coords.longitude };
        setSpots((walked) => (walked && (walked.length === 0 || distance(walked.at(-1)!, spot) >= STEP) ? [...walked, spot] : walked));
      },
      (error) => {
        // No reading yet is not the end: the phone keeps trying.
        if (error.code !== error.PERMISSION_DENIED) return;
        stop.current();
        setSpots(null);
        setProblem(t("gps.blocked"));
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
    );
    // A phone that sleeps stops counting steps, so the screen stays on while walking.
    let screen: WakeLockSentinel | undefined;
    let over = false;
    void navigator.wakeLock?.request("screen").then((lock) => { if (over) void lock.release(); else screen = lock; }, () => {});
    stop.current = () => {
      over = true;
      navigator.geolocation.clearWatch(watch);
      void screen?.release();
      stop.current = () => {};
    };
  }
  function finish() {
    const walked = spots ?? [];
    stop.current();
    setSpots(null);
    const acres = acresInside(walked);
    if (acres < 0.02) return setProblem(t("gps.tooSmall"));
    if (distance(walked[0]!, walked.at(-1)!) > OPEN_GAP) return setProblem(t("gps.notClosed"));
    const text = acres.toFixed(2);
    onMeasured(text);
    setDone(t("gps.done", { acres: text }));
  }
  if (spots === null)
    return (
      <div className="grid gap-2">
        <button type="button" className={`${ui.secondary} min-h-14 text-lg`} onClick={start}><Footprints aria-hidden className="size-5" /> {t("gps.start")}</button>
        <p className="text-base text-muted">{t("gps.help")}</p>
        {done && <p role="status" className="rounded-xl bg-gold-50 p-3 text-lg text-gold-700">{done}</p>}
        <Problem text={problem} />
      </div>
    );
  return (
    <div className="grid gap-3 rounded-xl border-2 border-brand-600 bg-brand-50 p-4">
      <p className="text-lg font-semibold">{t("gps.walk")}</p>
      <p className="text-3xl font-bold">{t("gps.now", { acres: acresInside(spots).toFixed(2) })}</p>
      <p role="status" className="text-base text-muted">{off === null ? t("gps.finding") : off > SURE ? t("gps.weak", { metres: off }) : t("gps.good", { metres: off, count: spots.length })}</p>
      <button type="button" className={`${ui.primary} min-h-14 text-lg`} onClick={finish}>{t("gps.finish")}</button>
      <button type="button" className={`${ui.secondary} min-h-12`} onClick={() => { stop.current(); setSpots(null); }}>{t("gps.cancel")}</button>
    </div>
  );
}
