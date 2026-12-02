import { captchaToken as captchaToken_ } from './captcha';
import {
  createClient,
  type AuthError,
  type Session,
  type SupabaseClient,
  type UserIdentity,
} from '@supabase/supabase-js';
import { create } from 'zustand';
import { hostedMode, supabasePublishableKey, supabaseUrl } from './hostedMode';
import type { Database } from './supabase.types';

/** Sign-in options shown on the sign-in screen. Add a provider here to offer it. */
export const oauthProviders = [
  { id: 'google', name: 'Google', label: 'Continue with Google' },
  { id: 'github', name: 'GitHub', label: 'Continue with GitHub' },
] as const;
export type OAuthProvider = (typeof oauthProviders)[number]['id'];

export type AuthStatus = 'loading' | 'signedOut' | 'signedIn' | 'expired' | 'error';
type AuthState = {
  status: AuthStatus;
  session: Session | null;
  error: string;
  /** The action whose request or redirect is starting, for busy buttons. */
  pending: string | null;
  /** A guest asked to sign in or create an account (the sign-in page over their session). */
  signInOpen: boolean;
  /** A one-off message for the sign-in page (account deleted…). */
  notice: string;
};

export const useAuth = create<AuthState>(() => ({
  status: hostedMode ? 'loading' : 'signedIn',
  session: null,
  error: '',
  pending: null,
  signInOpen: false,
  notice: '',
}));

/** A guest is a Supabase anonymous user: keys and models work, canvases stay on the device. */
export const isGuestSession = (session: Session | null | undefined) =>
  Boolean(session?.user.is_anonymous);
export const useIsGuest = () => useAuth((s) => isGuestSession(s.session));

export const supabase: SupabaseClient<Database> | null =
  hostedMode && supabaseUrl && supabasePublishableKey
    ? createClient<Database>(supabaseUrl, supabasePublishableKey, {
        auth: {
          flowType: 'pkce',
          detectSessionInUrl: true,
          persistSession: true,
          autoRefreshToken: true,
        },
      })
    : null;

/** Plain-language messages for Supabase Auth error codes (see Supabase "Error codes"). */
export function authMessage(error: Pick<AuthError, 'code' | 'message'> | null | undefined) {
  if (!error) return '';
  switch (error.code) {
    case 'user_already_exists':
    case 'email_exists':
      return 'An account with this email already exists. Sign in instead.';
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit':
      return 'Too many attempts. Wait a few minutes, then try again.';
    case 'otp_expired':
      return 'That link has expired or was already used. Request a new one.';
    case 'identity_already_exists':
      return 'That sign-in method already belongs to another account. Sign in to that account instead.';
    case 'anonymous_provider_disabled':
      return 'Guest mode is not enabled yet. Sign in or create an account to continue.';
    case 'manual_linking_disabled':
      return 'Linking sign-in methods is not enabled yet. Try again later.';
    case 'single_identity_not_deletable':
      return 'Keep at least one way to sign in.';
    case 'signup_disabled':
    case 'email_provider_disabled':
      return 'Email sign-up is not available right now. Continue with Google or GitHub.';
    case 'validation_failed':
      return 'Check the email address and try again.';
    default:
      return 'Something went wrong. Check your connection and try again.';
  }
}

/** Auth redirects report errors in the query or hash; read them once, then tidy the URL. */
function takeRedirectError() {
  const params = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const code = params.get('error_code') || hash.get('error_code') || '';
  const description =
    params.get('error_description') ||
    hash.get('error_description') ||
    params.get('error') ||
    hash.get('error');
  const deleted = params.get('deleted') === '1';
  const keys = ['code', 'error', 'error_code', 'error_description', 'state', 'type', 'deleted'];
  if (
    keys.some((key) => params.has(key)) ||
    hash.has('error') ||
    hash.has('access_token') ||
    hash.has('error_code')
  ) {
    keys.forEach((key) => params.delete(key));
    const query = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
  }
  if (deleted) return { notice: 'Your account and its data were deleted.', error: '' };
  if (!description && !code) return { notice: '', error: '' };
  const error = code
    ? authMessage({ code, message: description ?? '' })
    : (description ?? '').replace(/\+/g, ' ').slice(0, 300);
  return { notice: '', error };
}

let started = false;
export function initAuth() {
  if (!hostedMode || started) return;
  started = true;
  if (!supabase) {
    useAuth.setState({ status: 'error', error: 'Sign-in is not configured for this deployment.' });
    return;
  }
  supabase.auth.onAuthStateChange((event, session) => {
    // Supabase may call back synchronously; keep this handler free of awaits.
    if (session)
      useAuth.setState((s) => ({
        status: 'signedIn',
        session,
        error: '',
        pending: null,
        // A full sign-in (or an upgrade) closes the guest's sign-in page.
        signInOpen: s.signInOpen && isGuestSession(session),
      }));
    else if (event === 'SIGNED_OUT' || event === 'INITIAL_SESSION')
      useAuth.setState((s) => ({
        status: s.status === 'expired' ? 'expired' : 'signedOut',
        session: null,
        pending: null,
        signInOpen: false,
      }));
  });
  void supabase.auth.getSession().then(({ data, error }) => {
    const redirect = takeRedirectError();
    if (data.session)
      useAuth.setState({
        status: 'signedIn',
        session: data.session,
        error: '',
        pending: null,
        notice: redirect.notice,
      });
    else
      useAuth.setState({
        status: redirect.error || error ? 'error' : 'signedOut',
        session: null,
        notice: redirect.notice,
        // Email links use PKCE: opened in another browser the exchange fails, though a
        // confirmation link has still confirmed the address.
        error:
          redirect.error ||
          (error
            ? 'This link could not sign you in here. Links work in the browser where you asked for them. If you were confirming your email, it may already be confirmed.'
            : ''),
      });
  });
}

const origin = () => `${window.location.origin}/`;
type Result = { ok: true } | { ok: false; error: string; code?: string };
async function run(pending: string, task: () => Promise<{ error: AuthError | null }>) {
  if (!supabase) return { ok: false, error: 'Sign-in is not configured.' } as Result;
  useAuth.setState({ pending, error: '' });
  try {
    const { error } = await task();
    useAuth.setState({ pending: null });
    return error
      ? ({ ok: false, error: authMessage(error), code: error.code } as Result)
      : ({ ok: true } as Result);
  } catch {
    useAuth.setState({ pending: null });
    return { ok: false, error: authMessage({ code: undefined, message: '' }) } as Result;
  }
}

/** OAuth sign-in. A guest who chooses "Create account" links instead, keeping their data. */
export async function signIn(provider: OAuthProvider, options: { link?: boolean } = {}) {
  const result = await run(provider, async () => {
    const response = options.link
      ? await supabase!.auth.linkIdentity({ provider, options: { redirectTo: origin() } })
      : await supabase!.auth.signInWithOAuth({ provider, options: { redirectTo: origin() } });
    return { error: response.error };
  });
  // On success the browser is already leaving for the provider: keep the button busy.
  if (result.ok) useAuth.setState({ pending: provider });
  return result;
}

export async function continueAsGuest() {
  let captchaToken: string | undefined;
  useAuth.setState({ pending: 'guest', error: '' });
  try {
    captchaToken = await captchaToken_();
  } catch (error) {
    useAuth.setState({ pending: null });
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'The captcha check failed.',
    } as Result;
  }
  return run('guest', () =>
    supabase!.auth.signInAnonymously(captchaToken ? { options: { captchaToken } } : undefined),
  );
}

export async function identities(): Promise<UserIdentity[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.auth.getUserIdentities();
  return error || !data ? [] : data.identities;
}

export const unlinkIdentity = (identity: UserIdentity) =>
  run(`unlink-${identity.provider}`, () => supabase!.auth.unlinkIdentity(identity));

/** Ends the session on this device. Callers flush and clear workspace data first. */
export async function signOut(scope: 'local' | 'global' = 'local') {
  const result = await supabase?.auth.signOut({ scope }).catch(() => ({ error: null }));
  useAuth.setState({ status: 'signedOut', session: null, error: '', signInOpen: false });
  return !result?.error;
}

/** The server rejected the session: show the sign-in screen with an explanation. */
export function sessionExpired() {
  if (!hostedMode || useAuth.getState().status !== 'signedIn') return;
  useAuth.setState({ status: 'expired', session: null, signInOpen: false });
  void supabase?.auth.signOut({ scope: 'local' }).catch(() => {});
}

export async function accessToken() {
  if (!supabase) return undefined;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token;
}
