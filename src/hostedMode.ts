/**
 * Build-time mode. `VITE_BRANCHBOARD_MODE=hosted` (Vercel) turns on Supabase accounts, synced
 * boards and per-user keys. These values are public: never put a secret in a VITE_ variable.
 */
export const hostedMode = import.meta.env.VITE_BRANCHBOARD_MODE === 'hosted';
export const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').replace(/\/+$/, '');
export const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '';
