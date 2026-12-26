"use client";
import { useEffect, useRef, useState } from "react";
import { layout } from "@/lib/sankey";
import type { FlowLink, FlowNode } from "@/shared/schemas/flow";

const WIDE = 640;

/**
 * Boxes joined by bands: the wider the band, the more goes that way. Point at a part to see it, press it to keep it open.
 * Every box is a button for the keyboard. The bands are in the table below the chart too.
 */
export function Sankey({ nodes, links, label, name, amount, color, active, onPoint, onOpen }: {
  nodes: FlowNode[]; links: FlowLink[]; label: string;
  name: (id: string) => string; amount: (value: number) => string; color: (from: string, to?: string) => string;
  /** The box ("queued") or band ("call>booked") to make strong. */
  active: string | null; onPoint: (part: string | null) => void; onOpen: (part: string) => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const watch = new ResizeObserver(([entry]) => setWidth(Math.floor(entry!.contentRect.width)));
    watch.observe(frame.current!);
    return () => watch.disconnect();
  }, []);
  const wide = width >= WIDE;
  const last = Math.max(0, ...nodes.map(({ column }) => column));
  const side = wide ? 160 : 0;
  const boxWidth = wide ? 16 : 10;
  const { boxes, bands, height } = layout(nodes, links, { width, boxWidth, left: side, right: side, label: wide ? 42 : 46, gap: wide ? 10 : 6 });
  const step = (width - 2 * side - boxWidth) / Math.max(1, last);
  const touches = (from: string, to: string) => !active || active === `${from}>${to}` || active === from || active === to;
  const strong = new Set(active ? [active, ...bands.filter(({ from, to }) => touches(from, to)).flatMap(({ from, to }) => [from, to])] : []);
  return (
    <div ref={frame} className="sankey" role="group" aria-label={label} style={{ height: height || 420 }} onPointerLeave={() => onPoint(null)}>
      {width > 0 && (
        <>
          <svg width={width} height={height} aria-hidden>
            {bands.map(({ from, to, path }) => (
              <path
                key={`${from}>${to}`} d={path} fill={color(from, to)} stroke="transparent" strokeWidth={8} data-dim={!touches(from, to)}
                onPointerEnter={(event) => event.pointerType === "mouse" && onPoint(`${from}>${to}`)} onClick={() => onOpen(`${from}>${to}`)}
              />
            ))}
            {boxes.map((box) => <rect key={box.id} x={box.x} y={box.y} width={boxWidth} height={box.h} rx={Math.min(4, box.h / 2)} fill={color(box.id)} />)}
          </svg>
          {boxes.map((box) => {
            // On a computer the outer names stand beside the chart. Elsewhere they stand on the bands.
            const before = wide ? box.column === 0 : box.column === last && last > 0;
            const room = wide ? (box.column > 0 && box.column < last ? step - 24 : side - 12) : step / (box.column === 0 || last < 2 ? 1.6 : 2) - 8;
            return (
              <button
                key={box.id} type="button" data-dim={active !== null && !strong.has(box.id)}
                className={before ? "justify-end text-right" : ""}
                style={{ top: box.y + box.h / 2 - box.slot / 2, height: box.slot, width: room + boxWidth + 8, ...(before ? { left: box.x - room - 8 } : { left: box.x }) }}
                onPointerEnter={(event) => event.pointerType === "mouse" && onPoint(box.id)} onFocus={(event) => event.currentTarget.matches(":focus-visible") && onPoint(box.id)}
                onClick={() => onOpen(box.id)}
              >
                <span style={before ? { marginRight: boxWidth + 8 } : { marginLeft: boxWidth + 8 }}>
                  <b>{amount(box.value)}</b>
                  <span>{name(box.id)}</span>
                </span>
              </button>
            );
          })}
        </>
      )}
    </div>
  );
}
