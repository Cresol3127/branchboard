export type Rect = { x: number; y: number; width: number; height: number };
export type Segment = { x1: number; y1: number; x2: number; y2: number };

const center = (r: Rect) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });

/** Distance along a unit direction from a rectangle's centre to its border. */
function exitDistance(r: Rect, ux: number, uy: number) {
  const tx = ux ? r.width / 2 / Math.abs(ux) : Infinity;
  const ty = uy ? r.height / 2 / Math.abs(uy) : Infinity;
  return Math.min(tx, ty);
}

/**
 * The visible part of the line joining two card centres: from the source border to the
 * target border. Returns null when the cards overlap so no stretch lies between them.
 */
export function centerSegment(from: Rect, to: Rect): Segment | null {
  const a = center(from);
  const b = center(to);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (!Number.isFinite(length) || length < 1) return null;
  const ux = dx / length;
  const uy = dy / length;
  const start = exitDistance(from, ux, uy);
  const end = length - exitDistance(to, ux, uy);
  if (end - start < 1) return null;
  return {
    x1: a.x + ux * start,
    y1: a.y + uy * start,
    x2: a.x + ux * end,
    y2: a.y + uy * end,
  };
}
