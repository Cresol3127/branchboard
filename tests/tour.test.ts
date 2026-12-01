import { afterEach, describe, expect, it, vi } from 'vitest';
import { markTourSeen, placeCard, tourSeen, tourSteps, TOUR_KEY } from '../src/tour';

const viewport = { width: 1440, height: 960 };
const card = { width: 340, height: 200 };

describe('placeCard', () => {
  it('centers the card when there is no spotlight', () => {
    expect(placeCard(null, card, viewport)).toEqual({ left: 550, top: 380 });
  });

  it('prefers below the target, centered and clamped inside the viewport', () => {
    expect(placeCard({ left: 0, top: 0, width: 100, height: 40 }, card, viewport)).toEqual({
      left: 16,
      top: 56,
    });
  });

  it('goes above a target near the bottom', () => {
    expect(placeCard({ left: 500, top: 840, width: 400, height: 100 }, card, viewport)).toEqual({
      left: 530,
      top: 624,
    });
  });

  it('goes beside a full-height target', () => {
    expect(placeCard({ left: 0, top: 0, width: 260, height: 960 }, card, viewport)).toEqual({
      left: 276,
      top: 380,
    });
  });

  it('floats over a target that fills the screen', () => {
    const spot = placeCard({ left: 0, top: 0, width: 1440, height: 960 }, card, viewport);
    expect(spot.top + card.height).toBeLessThanOrEqual(viewport.height - 16);
    expect(spot.left).toBe(550);
  });
});

describe('tour seen state', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('remembers completion', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    });
    expect(tourSeen()).toBe(false);
    markTourSeen();
    expect(store.get(TOUR_KEY)).toBe('done');
    expect(tourSeen()).toBe(true);
  });

  it('does not throw, or show on every load, when storage is blocked', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    expect(() => markTourSeen()).not.toThrow();
    expect(tourSeen()).toBe(true);
  });
});

it('opens with a welcome card and spotlights an element on every other step', () => {
  expect(tourSteps[0].target).toBeUndefined();
  expect(tourSteps.slice(1).every((step) => step.target)).toBe(true);
  expect(new Set(tourSteps.map((step) => step.id)).size).toBe(tourSteps.length);
});
