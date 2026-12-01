import { describe, expect, it } from 'vitest';
import { centerSegment, curvedEdge } from '../src/edgeGeometry';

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

describe('curved connections', () => {
  it('leaves the bottom midpoint and enters the top midpoint for a card below', () => {
    const curve = curvedEdge(card(0, 0), card(200, 200))!;
    expect(curve.start).toEqual({ x: 50, y: 60 });
    expect(curve.end).toEqual({ x: 250, y: 200 });
    expect(curve.path).toBe('M 50,60 C 50,130 250,130 250,200');
    // The S-curve bends through the middle between the two borders.
    expect(curve.midpoint).toEqual({ x: 150, y: 130 });
  });

  it('uses facing sides for a card beside, above or to the left', () => {
    const beside = curvedEdge(card(0, 0), card(300, 0))!;
    expect(beside.start).toEqual({ x: 100, y: 30 });
    expect(beside.end).toEqual({ x: 300, y: 30 });
    const above = curvedEdge(card(0, 300), card(0, 0))!;
    expect(above.start).toEqual({ x: 50, y: 300 });
    expect(above.end).toEqual({ x: 50, y: 60 });
    const left = curvedEdge(card(300, 0), card(0, 0))!;
    expect(left.start).toEqual({ x: 300, y: 30 });
    expect(left.end).toEqual({ x: 100, y: 30 });
  });

  it('chooses the dominant axis relative to card sizes', () => {
    // 150 across and 90 down is mostly sideways for wide cards.
    expect(curvedEdge(card(0, 0, 100, 60), card(250, 90, 100, 60))!.start.x).toBe(100);
    // 40 across and 140 down is mostly downward.
    expect(curvedEdge(card(0, 0, 100, 60), card(40, 140, 100, 60))!.start.y).toBe(60);
  });

  it('draws nothing for overlapping or coincident cards', () => {
    expect(curvedEdge(card(0, 0), card(50, 10))).toBeNull();
    expect(curvedEdge(card(0, 0), card(0, 0))).toBeNull();
  });
});
