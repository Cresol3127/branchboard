import { ArrowLeft, GitBranch, LoaderCircle } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import {
  continueAsGuest,
  isGuestSession,
  oauthProviders,
  signIn,
  useAuth,
  type OAuthProvider,
} from '../auth';

/** Local brand glyphs (no remote images): Google "G" and the GitHub mark. */
export function ProviderGlyph({ id }: { id: OAuthProvider }) {
  if (id === 'google')
    return (
      <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true">
        <path
          fill="#EA4335"
          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
        />
        <path
          fill="#4285F4"
          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
        />
        <path
          fill="#FBBC05"
          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
        />
        <path
          fill="#34A853"
          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
        />
      </svg>
    );
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="currentColor">
      <path d="M12 .5C5.65.5.5 5.65.5 12a11.5 11.5 0 0 0 7.86 10.92c.58.1.79-.25.79-.56v-2c-3.2.7-3.87-1.37-3.87-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.56-.29-5.25-1.28-5.25-5.69 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.42-2.69 5.39-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5z" />
    </svg>
  );
}

export function Brand() {
  return (
    <div className="auth-brand">
      <span className="brand-mark" aria-hidden="true">
        <GitBranch size={22} />
      </span>
      <span>branchboard</span>
    </div>
  );
}

const SOURCE_URL = 'https://github.com/Cresol3127/branchboard';

/**
 * The sign-in page: Google or GitHub, plus "Continue without an account". A guest who opens it
 * to keep their work links the provider to the guest (same account, keys kept).
 */
export function SignIn() {
  const { status, error: authError, pending, notice, session } = useAuth();
  const guest = isGuestSession(session);
  const [error, setError] = useState('');
  const busy = pending !== null;
  const title = guest
    ? 'Keep your work'
    : status === 'expired'
      ? 'Your session expired'
      : 'Sign in to BranchBoard';
  const lead = guest
    ? 'Create an account to sync your canvases between devices. Your saved keys come with you.'
    : status === 'expired'
      ? 'Sign in again to keep working. Changes made on this device are kept and sync once you are back.'
      : 'Branch, compare and merge AI conversations on one canvas.';
  const shownError = error || (status === 'error' ? authError : '');

  return (
    <main className="auth-screen">
      <section className="auth-card" aria-labelledby="auth-title">
        <div className="auth-top">
          <Brand />
          {guest && (
            <button
              type="button"
              className="auth-text-button"
              onClick={() => useAuth.setState({ signInOpen: false })}
            >
              <ArrowLeft size={18} aria-hidden="true" /> Back to canvas
            </button>
          )}
        </div>
        <h1 id="auth-title">{title}</h1>
        <p className="auth-lead">{lead}</p>
        {notice && (
          <p className="auth-notice" role="status">
            {notice}
          </p>
        )}
        {shownError && (
          <div className="auth-error" role="alert">
            <span>{shownError}</span>
          </div>
        )}

        <div className="auth-actions">
          {oauthProviders.map((provider) => (
            <button
              key={provider.id}
              type="button"
              className="auth-provider"
              disabled={busy}
              aria-busy={pending === provider.id}
              onClick={async () => {
                setError('');
                const result = await signIn(provider.id, { link: guest });
                if (!result.ok) setError(result.error);
              }}
            >
              {pending === provider.id ? (
                <LoaderCircle className="auth-spinner" size={20} aria-hidden="true" />
              ) : (
                <ProviderGlyph id={provider.id} />
              )}
              <span>{provider.label}</span>
            </button>
          ))}
        </div>

        {!guest && (
          <div className="auth-guest">
            <button
              type="button"
              className="auth-text-button"
              disabled={busy}
              onClick={async () => {
                setError('');
                const result = await continueAsGuest();
                if (!result.ok) setError(result.error);
              }}
            >
              {pending === 'guest' && (
                <LoaderCircle className="auth-spinner" size={18} aria-hidden="true" />
              )}
              Continue without an account
            </button>
            <p className="auth-note">
              Everything works on this device. Canvases sync only with an account.
            </p>
          </div>
        )}

        <footer className="auth-footer">
          <details>
            <summary>What we store</summary>
            <p>
              With an account: your email, your canvases (so they sync) and your API keys, encrypted
              on the server and never sent back to your browser. As a guest: only your encrypted
              keys. Canvases stay on this device, and guest data is deleted after 30 days without
              use.
            </p>
          </details>
          <a href={SOURCE_URL} target="_blank" rel="noreferrer">
            Open source on GitHub
          </a>
        </footer>
      </section>
    </main>
  );
}

/** Loading or blocking state before the workspace can open. */
export function AuthSplash({
  message,
  error,
  onRetry,
  children,
}: {
  message: string;
  error?: boolean;
  onRetry?: () => void;
  children?: ReactNode;
}) {
  return (
    <main className="auth-screen">
      <section className="auth-card auth-card-compact" aria-live="polite">
        <Brand />
        <p className={error ? 'auth-error' : 'auth-status'} role={error ? 'alert' : 'status'}>
          {!error && !children && (
            <LoaderCircle className="auth-spinner" size={20} aria-hidden="true" />
          )}
          {message}
        </p>
        {children}
        {onRetry && (
          <button type="button" className="auth-tonal" onClick={onRetry}>
            Try again
          </button>
        )}
      </section>
    </main>
  );
}
