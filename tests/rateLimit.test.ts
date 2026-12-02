import { describe, expect, it } from 'vitest';
import { createRateLimiter } from '../server/rateLimit';

describe('rate limiter', () => {
  it('allows up to max hits per window, then reports when to retry', () => {
    let time = 0;
    const limiter = createRateLimiter({ max: 2, windowMs: 1000 }, 100, () => time);
    expect(limiter.hit('a')).toEqual({ ok: true });
    expect(limiter.hit('a')).toEqual({ ok: true });
    time = 400;
    expect(limiter.hit('a')).toEqual({ ok: false, retryAfterSeconds: 1 });
    expect(limiter.hit('b')).toEqual({ ok: true });
    time = 1000;
    expect(limiter.hit('a')).toEqual({ ok: true });
  });

  it('never grows past its key limit', () => {
    const limiter = createRateLimiter({ max: 1, windowMs: 1000 }, 3, () => 0);
    for (let i = 0; i < 50; i++) limiter.hit(`key-${i}`);
    expect(limiter.hit('key-49')).toEqual({ ok: false, retryAfterSeconds: 1 });
  });
});
