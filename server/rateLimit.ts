/**
 * Small fixed-window rate limiter for hosted mode. State lives in memory, so on serverless it is
 * per instance and best effort: it stops floods and runaway clients, while the database triggers
 * (see supabase/migrations/*_abuse_limits.sql) are the limits that hold across instances.
 */
export type Limit = { max: number; windowMs: number };

export type Verdict = { ok: true } | { ok: false; retryAfterSeconds: number };

export function createRateLimiter(limit: Limit, maxKeys = 5000, now: () => number = Date.now) {
  const windows = new Map<string, { start: number; count: number }>();
  return {
    hit(key: string): Verdict {
      const time = now();
      if (windows.size >= maxKeys) {
        // Drop expired windows first; if the table is still full, start over rather than grow.
        for (const [name, entry] of windows)
          if (time - entry.start >= limit.windowMs) windows.delete(name);
        if (windows.size >= maxKeys) windows.clear();
      }
      let entry = windows.get(key);
      if (!entry || time - entry.start >= limit.windowMs) {
        entry = { start: time, count: 0 };
        windows.set(key, entry);
      }
      entry.count++;
      if (entry.count <= limit.max) return { ok: true };
      return {
        ok: false,
        retryAfterSeconds: Math.max(1, Math.ceil((entry.start + limit.windowMs - time) / 1000)),
      };
    },
  };
}

const minute = 60_000;
const hour = 60 * minute;

/** Defaults per signed-in user (or per IP before sign-in is verified). */
export const defaultLimits = {
  /** Every /api request, per IP, checked before the token is even verified. */
  ip: { max: 600, windowMs: minute },
  /** Every /api request of one account. */
  user: { max: 300, windowMs: minute },
  chat: { max: 30, windowMs: minute },
  test: { max: 6, windowMs: minute },
  config: { max: 30, windowMs: minute },
  discovery: { max: 30, windowMs: minute },
  account: { max: 3, windowMs: hour },
} satisfies Record<string, Limit>;

export type LimitName = keyof typeof defaultLimits;
export type Limits = Record<LimitName, Limit>;
