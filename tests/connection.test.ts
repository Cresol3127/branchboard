import { afterEach, describe, expect, it, vi } from 'vitest';
import { setOnline, useConnection } from '../src/connection';

afterEach(() => {
  vi.useRealTimers();
  setOnline(true);
});

describe('connection state', () => {
  it('reports offline, then a short "back online" moment, then nothing', () => {
    vi.useFakeTimers();
    setOnline(false);
    expect(useConnection.getState()).toMatchObject({ online: false, reconnected: false });
    setOnline(true);
    expect(useConnection.getState()).toMatchObject({ online: true, reconnected: true });
    vi.advanceTimersByTime(4000);
    expect(useConnection.getState().reconnected).toBe(false);
  });
  it('does not announce a reconnect that never was a disconnect', () => {
    setOnline(true);
    expect(useConnection.getState().reconnected).toBe(false);
  });
});
