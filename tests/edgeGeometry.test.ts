import { describe, expect, it } from 'vitest';
import { centerSegment } from '../src/edgeGeometry';

const card = (x: number, y: number, width = 100, height = 60) => ({ x, y, width, height });

describe('centre-to-centre connections', () => {
  it('runs between facing borders on the line joining both centres', () => {
    expect(centerSegment(card(0, 0), card(300, 0))).toEqual({ x1: 100, y1: 30, x2: 300, y2: 30 });
    expect(centerSegment(card(0, 0), card(0, 200))).toEqual({ x1: 50, y1: 60, x2: 50, y2: 200 });
  });

  it('aims diagonals at the centres and stays outside both cards', () => {
    const segment = centerSegment(card(0, 0), card(200, 200))!;
    // Both endpoints lie on the centre line y - 30 = x - 50.
    expect(segment.y1 - 30).toBeCloseTo(segment.x1 - 50);
    expect(segment.y2 - 230).toBeCloseTo(segment.x2 - 250);
    expect(segment.y1).toBeCloseTo(60); // leaves through the source's bottom border
    expect(segment.y2).toBeCloseTo(200); // enters through the target's top border
  });

  it('draws nothing for overlapping or coincident cards', () => {
    expect(centerSegment(card(0, 0), card(50, 10))).toBeNull();
    expect(centerSegment(card(0, 0), card(0, 0))).toBeNull();
  });
});
