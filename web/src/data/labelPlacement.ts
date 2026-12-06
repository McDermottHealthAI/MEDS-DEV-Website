/**
 * Where each bubble's label goes in a bubble chart (components/DatasetCompare.tsx): right of the bubble, else left of
 * it, else shifted up or down, whichever first stays inside the plot area and overlaps neither a label placed before
 * it (larger bubbles' labels first) nor another bubble. Label widths are estimated from their length (12px text).
 */
export interface Placed {
  x: number;
  y: number;
  textAnchor: "start" | "end";
}

const CHAR_W = 7;
const HALF_H = 6;

export function placeLabels(
  points: { id: string; x: number; y: number; r: number; text: string }[],
  bounds: { left: number; right: number },
): Map<string, Placed> {
  type Box = { x0: number; x1: number; y0: number; y1: number };
  const placed: Box[] = [];
  const bubbles = points.map((p) => ({ id: p.id, x0: p.x - p.r, x1: p.x + p.r, y0: p.y - p.r, y1: p.y + p.r }));
  const hit = (a: Box, b: Box) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
  const out = new Map<string, Placed>();
  for (const p of [...points].sort((a, b) => b.r - a.r)) {
    const w = p.text.length * CHAR_W;
    const tries: Placed[] = [0, -13, 13, -26, 26].flatMap((dy) => [
      { x: p.x + p.r + 3, y: p.y + dy, textAnchor: "start" as const },
      { x: p.x - p.r - 3, y: p.y + dy, textAnchor: "end" as const },
    ]);
    const box = (t: Placed): Box => ({ x0: t.textAnchor === "start" ? t.x : t.x - w, x1: t.textAnchor === "start" ? t.x + w : t.x, y0: t.y - HALF_H, y1: t.y + HALF_H });
    const inside = tries.filter((t) => box(t).x0 >= bounds.left && box(t).x1 <= bounds.right);
    const free = (t: Placed) => !placed.some((o) => hit(box(t), o)) && !bubbles.some((b) => b.id !== p.id && hit(box(t), b));
    const pick = inside.find(free) ?? inside.find((t) => !placed.some((o) => hit(box(t), o))) ?? inside[0] ?? tries[0];
    placed.push(box(pick));
    out.set(p.id, pick);
  }
  return out;
}
