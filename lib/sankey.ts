// Works out where the boxes and bands of a Sankey chart go. Pure sums, so it can be tested without a screen.

type NodeIn = { id: string; column: number; value: number };
type LinkIn = { from: string; to: string; value: number };
export type Box<N> = N & { x: number; y: number; h: number; slot: number };
export type Band<L> = L & { path: string; width: number };

const MOST_TALL = 280;
/** Even the smallest part can be seen and pointed at. */
const LEAST = 3;

/**
 * Each box is as tall as its value. A small box still gets a slot tall enough for its label, so labels never overlap,
 * and the chart grows taller when a column has many boxes.
 */
export function layout<N extends NodeIn, L extends LinkIn>(nodes: N[], links: L[], { width, boxWidth, left, right, label, gap }: {
  width: number; boxWidth: number; left: number; right: number; label: number; gap: number;
}): { boxes: Box<N>[]; bands: Band<L>[]; height: number } {
  const last = Math.max(1, ...nodes.map(({ column }) => column));
  const columns = Array.from({ length: last + 1 }, (_, column) => nodes.filter((node) => node.column === column));
  const largest = Math.max(1, ...columns.map((column) => column.reduce((sum, { value }) => sum + value, 0)));
  // The same scale for every column, so a band is as wide where it ends as where it starts.
  const crowded = Math.max(...columns.map((column) => column.length));
  const scale = Math.min(MOST_TALL, Math.max(220, crowded * label)) / largest;
  const tall = (value: number) => Math.max(LEAST, value * scale);
  const slot = (value: number) => Math.max(label, tall(value));
  const heights = columns.map((column) => column.reduce((sum, { value }) => sum + slot(value), 0) + Math.max(0, column.length - 1) * gap);
  const height = Math.ceil(Math.max(...heights));
  const step = (width - left - right - boxWidth) / last;
  const boxes: Box<N>[] = columns.flatMap((column, i) => {
    let y = (height - heights[i]!) / 2;
    return column.map((node) => {
      const [h, room] = [tall(node.value), slot(node.value)];
      const box = { ...node, x: left + i * step, y: y + (room - h) / 2, h, slot: room };
      y += room + gap;
      return box;
    });
  });
  const find = new Map(boxes.map((box) => [box.id, box]));
  const middle = (id: string) => find.get(id)!.y + find.get(id)!.h / 2;
  // Bands leave and arrive in the order of the boxes at their other end, so they cross as little as possible.
  const offsets = (side: "from" | "to", other: "from" | "to") => {
    const used = new Map<string, number>();
    const start = new Map<L, number>();
    for (const link of [...links].sort((a, b) => middle(a[other]) - middle(b[other]))) {
      const at = used.get(link[side]) ?? 0;
      start.set(link, at);
      used.set(link[side], at + link.value * scale);
    }
    return start;
  };
  const [out, into] = [offsets("from", "to"), offsets("to", "from")];
  const bands = links.map((link) => {
    const [a, b] = [find.get(link.from)!, find.get(link.to)!];
    const thick = Math.max(1.5, link.value * scale);
    const [x0, x1] = [a.x + boxWidth, b.x];
    const [y0, y1] = [a.y + out.get(link)!, b.y + into.get(link)!];
    const bend = (x0 + x1) / 2;
    const path = `M${x0},${y0}C${bend},${y0} ${bend},${y1} ${x1},${y1}V${y1 + thick}C${bend},${y1 + thick} ${bend},${y0 + thick} ${x0},${y0 + thick}Z`;
    return { ...link, path, width: thick };
  });
  return { boxes, bands, height };
}
