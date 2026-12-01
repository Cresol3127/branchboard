import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import { create } from 'zustand';
import { hostedMode, supabasePublishableKey, supabaseUrl } from './hostedMode';
import type { Database } from './supabase.types';

/** Sign-in options shown on the sign-in screen. Add a provider here to offer it. */
export const oauthProviders = [
  { id: 'google', label: 'Continue with Google' },
  { id: 'github', label: 'Continue with GitHub' },
] as const;
export type OAuthProvider = (typeof oauthProviders)[number]['id'];

export type AuthStatus = 'loading' | 'signedOut' | 'signedIn' | 'expired' | 'error';
type AuthState = {
  status: AuthStatus;
  session: Session | null;
  error: string;
  /** The provider whose redirect is starting, for the button's busy state. */
  pending: OAuthProvider | null;
};

export const useAuth = create<AuthState>(() => ({
  status: hostedMode ? 'loading' : 'signedIn',
  session: null,
  error: '',
  pending: null,
}));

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

/** OAuth redirects return errors in the query string or hash; read them once, then tidy the URL. */
function takeRedirectError() {
  const params = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const description =
    params.get('error_description') ||
    hash.get('error_description') ||
    params.get('error') ||
    hash.get('error');
  const keys = ['code', 'error', 'error_code', 'error_description', 'state'];
  if (keys.some((key) => params.has(key)) || hash.has('error') || hash.has('access_token')) {
    keys.forEach((key) => params.delete(key));
    const query = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
  }
  return description ? description.replace(/\+/g, ' ').slice(0, 300) : '';
}

let started = false;
export function initAuth() {
  if (!hostedMode || started) return;
  started = true;
  if (!supabase) {
    useAuth.setState({
      status: 'error',
      error: 'Sign-in is not configured for this deployment.',
    });
    return;
  }
  supabase.auth.onAuthStateChange((event, session) => {
    // Supabase may call back synchronously; keep this handler free of awaits.
    if (session) useAuth.setState({ status: 'signedIn', session, error: '', pending: null });
    else if (event === 'SIGNED_OUT' || event === 'INITIAL_SESSION')
      useAuth.setState((s) => ({
        status: s.status === 'expired' ? 'expired' : 'signedOut',
        session: null,
        pending: null,
      }));
  });
  void supabase.auth.getSession().then(({ data, error }) => {
    const redirectError = takeRedirectError();
    if (data.session)
      useAuth.setState({ status: 'signedIn', session: data.session, error: '', pending: null });
    else
      useAuth.setState({
        status: redirectError || error ? 'error' : 'signedOut',
        session: null,
        error: redirectError || (error ? 'Sign-in could not be completed. Please try again.' : ''),
      });
  });
}

export async function signIn(provider: OAuthProvider) {
  if (!supabase) return;
  useAuth.setState({ pending: provider, error: '' });
  const { error } = await supabase.auth.signInWithOAuth({
    provider,
    options: { redirectTo: `${window.location.origin}/` },
  });
  if (error)
    useAuth.setState({
      pending: null,
      status: 'error',
      error: 'Could not start sign-in. Check your connection and try again.',
    });
}

/** Ends the session on this device. Callers flush and clear workspace data first. */
export async function signOut() {
  useAuth.setState({ status: 'signedOut', session: null, error: '' });
  await supabase?.auth.signOut({ scope: 'local' }).catch(() => {});
}

/** The server rejected the session: show the sign-in screen with an explanation. */
export function sessionExpired() {
  if (!hostedMode || useAuth.getState().status !== 'signedIn') return;
  useAuth.setState({ status: 'expired', session: null });
  void supabase?.auth.signOut({ scope: 'local' }).catch(() => {});
}

export async function accessToken() {
  if (!supabase) return undefined;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token;
}
