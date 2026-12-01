import { accessToken, sessionExpired } from './auth';
import { hostedMode } from './hostedMode';

/**
 * fetch for this app's /api routes. In hosted mode it sends the Supabase access token and turns
 * a rejected session into the "session expired" screen. Other 401s (a provider without a key)
 * are ordinary errors for the caller.
 */
export async function apiFetch(input: string, init: RequestInit = {}) {
  if (!hostedMode) return fetch(input, init);
  const token = await accessToken();
  if (!token) {
    sessionExpired();
    return new Response(JSON.stringify({ error: 'Sign in to continue.', code: 'signed_out' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  const response = await fetch(input, { ...init, headers });
  if (response.status === 401) {
    const body = await response
      .clone()
      .json()
      .catch(() => null);
    if (body?.code === 'expired' || body?.code === 'signed_out') sessionExpired();
  }
  return response;
}
