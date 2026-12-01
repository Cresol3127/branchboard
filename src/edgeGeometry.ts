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

export type Point = { x: number; y: number };
export type Curve = {
  path: string;
  start: Point;
  end: Point;
  /** Where a control (such as the remove button) sits: the curve's visual middle. */
  midpoint: Point;
};

/**
 * A smooth connection between two cards. It leaves the facing border of the source at its
 * midpoint and enters the facing border of the target at its midpoint, bending like a
 * cubic bezier (the v1 look) so trees read as flowing branches. The side is chosen by the
 * dominant direction between the cards, so a card below gets a bottom-to-top curve and a
 * card beside gets a right-to-left one. The arrowhead follows the end tangent and so lands
 * on the border pointing straight into the target. Returns null when the cards overlap.
 */
export function curvedEdge(from: Rect, to: Rect): Curve | null {
  if (!centerSegment(from, to)) return null;
  const a = center(from);
  const b = center(to);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  // Compare the gap on each axis with the room the two cards take along it.
  const vertical =
    Math.abs(dy) / (from.height / 2 + to.height / 2) >=
    Math.abs(dx) / (from.width / 2 + to.width / 2);
  let start: Point;
  let end: Point;
  let c1: Point;
  let c2: Point;
  if (vertical) {
    const down = dy >= 0;
    start = { x: a.x, y: down ? from.y + from.height : from.y };
    end = { x: b.x, y: down ? to.y : to.y + to.height };
    const reach = Math.max(Math.abs(end.y - start.y) * 0.5, 24) * (down ? 1 : -1);
    c1 = { x: start.x, y: start.y + reach };
    c2 = { x: end.x, y: end.y - reach };
  } else {
    const right = dx >= 0;
    start = { x: right ? from.x + from.width : from.x, y: a.y };
    end = { x: right ? to.x : to.x + to.width, y: b.y };
    const reach = Math.max(Math.abs(end.x - start.x) * 0.5, 24) * (right ? 1 : -1);
    c1 = { x: start.x + reach, y: start.y };
    c2 = { x: end.x - reach, y: end.y };
  }
  return {
    path: `M ${start.x},${start.y} C ${c1.x},${c1.y} ${c2.x},${c2.y} ${end.x},${end.y}`,
    start,
    end,
    midpoint: {
      x: (start.x + 3 * c1.x + 3 * c2.x + end.x) / 8,
      y: (start.y + 3 * c1.y + 3 * c2.y + end.y) / 8,
    },
  };
}
