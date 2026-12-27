"use client";
import { useEffect, useRef } from "react";

/** From the middle outwards, so a voice opens the bars like a wave. */
const HALF = 9;
const BARS = Array.from({ length: HALF * 2 - 1 }, (_, i) => Math.abs(i - HALF + 1));
/** Speech is mostly below 3 kHz, which these first parts of the sound cover. */
const PARTS = 64 * 4;

/** Bars that move with the pitch and loudness of the microphone. Flat bars mean that no sound is coming in. */
export function SoundBars({ stream, className = "h-5" }: { stream: MediaStream | null; className?: string }) {
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!stream) return;
    let context: AudioContext;
    try {
      context = new AudioContext();
    } catch {
      return;
    }
    void context.resume();
    const meter = context.createAnalyser();
    meter.fftSize = PARTS;
    meter.minDecibels = -75;
    meter.maxDecibels = -20;
    meter.smoothingTimeConstant = 0.7;
    context.createMediaStreamSource(stream).connect(meter);
    const sound = new Uint8Array(meter.frequencyBinCount);
    let frame = 0;
    const draw = () => {
      meter.getByteFrequencyData(sound);
      // The first part is hum, not voice.
      BARS.forEach((from, i) => ((box.current?.children[i] as HTMLElement | undefined)?.style.setProperty("height", `${Math.max(14, (sound[from + 1]! / 255) * 100)}%`)));
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => {
      cancelAnimationFrame(frame);
      void context.close();
    };
  }, [stream]);
  return (
    <span ref={box} aria-hidden data-sound className={`inline-flex items-center gap-[3px] ${className}`}>
      {BARS.map((_, i) => <span key={i} className="w-[3px] rounded-full bg-current" style={{ height: "14%" }} />)}
    </span>
  );
}
