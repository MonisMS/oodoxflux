"use client";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { useTranslation } from "react-i18next";

/** A clean white sheet, as sharp as the screen, so the saved picture can be read on any background. */
function wipe(canvas: HTMLCanvasElement) {
  const { width, height } = canvas.getBoundingClientRect();
  const sharp = Math.max(window.devicePixelRatio || 1, 1);
  canvas.width = Math.round(width * sharp);
  canvas.height = Math.round(height * sharp);
  const pen = canvas.getContext("2d");
  if (!pen) return;
  pen.scale(sharp, sharp);
  pen.fillStyle = "#ffffff";
  pen.fillRect(0, 0, width, height);
  pen.strokeStyle = "#111827";
  pen.lineWidth = 3;
  pen.lineCap = pen.lineJoin = "round";
}

/** The farmer signs with a finger. Hands over a small PNG after each stroke, or null when it is cleared. */
export function Signature({ onSigned }: { onSigned: (png: string | null) => void }) {
  const { t } = useTranslation();
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [signed, setSigned] = useState(false);
  useEffect(() => wipe(canvas.current!), []);
  const at = (event: PointerEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top] as const;
  };
  const start = (event: PointerEvent<HTMLCanvasElement>) => {
    const pen = event.currentTarget.getContext("2d");
    if (!pen) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pen.beginPath();
    pen.moveTo(...at(event));
    drawing.current = true;
  };
  const move = (event: PointerEvent<HTMLCanvasElement>) => {
    const pen = event.currentTarget.getContext("2d");
    if (!drawing.current || !pen) return;
    pen.lineTo(...at(event));
    pen.stroke();
    if (!signed) setSigned(true);
  };
  const end = () => {
    // A tap draws nothing, so it is not a signature.
    if (drawing.current && signed) onSigned(canvas.current!.toDataURL("image/png"));
    drawing.current = false;
  };
  const clear = () => {
    wipe(canvas.current!);
    setSigned(false);
    onSigned(null);
  };
  return (
    <div className="grid gap-1.5">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <span className="text-[1.0625rem] font-medium">{t("jobs.farmer.signature")}</span>
        {signed && <button type="button" className="min-h-11 px-2 font-semibold text-brand-700" onClick={clear}>{t("jobs.farmer.clearSign")}</button>}
      </div>
      <canvas ref={canvas} role="img" aria-label={t("jobs.farmer.signature")} className="h-36 w-full touch-none rounded-lg border border-line-strong bg-white"
        onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end} />
    </div>
  );
}
