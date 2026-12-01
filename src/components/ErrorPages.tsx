import { Component, useState, type ErrorInfo, type ReactNode } from 'react';
import { Copy, Download, Home, RotateCw } from 'lucide-react';
import { Brand } from './SignIn';

function ErrorFrame({
  code,
  title,
  children,
}: {
  code?: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <main className="auth-screen">
      <section className="auth-card error-card" aria-labelledby="error-title">
        <Brand />
        {code && (
          <p className="error-code" aria-hidden="true">
            {code}
          </p>
        )}
        <h1 id="error-title">{title}</h1>
        {children}
      </section>
    </main>
  );
}

/** Any path the app does not know (the server sends every path to the app). */
export function NotFound() {
  return (
    <ErrorFrame code="404" title="This page doesn't exist">
      <p className="auth-lead">
        The link may be mistyped or out of date. Your canvases are safe on the main page.
      </p>
      <a className="auth-primary" href="/">
        <Home size={18} aria-hidden="true" /> Go to your canvases
      </a>
    </ErrorFrame>
  );
}

/** Download the saved workspace straight from storage, even if the app itself cannot start. */
function downloadSavedCanvases() {
  const raw = localStorage.getItem('branchboard.workspace.v1');
  if (!raw) return false;
  const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'branchboard-recovered-canvases.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

export function CrashPage({ error }: { error: Error }) {
  const [status, setStatus] = useState('');
  const details = `${error.name}: ${error.message}\n${(error.stack ?? '').split('\n').slice(1, 8).join('\n')}\n${navigator.userAgent}`;
  return (
    <ErrorFrame title="Something went wrong">
      <p className="auth-lead">
        BranchBoard hit an unexpected error. Your canvases are saved on this device. Reloading
        usually fixes it.
      </p>
      <div className="auth-row">
        <button type="button" className="auth-primary" onClick={() => window.location.reload()}>
          <RotateCw size={18} aria-hidden="true" /> Reload
        </button>
        <button
          type="button"
          className="auth-tonal"
          onClick={() => {
            try {
              setStatus(
                downloadSavedCanvases()
                  ? 'Downloaded. Import it later from Workspace tools.'
                  : 'No saved canvases were found on this device.',
              );
            } catch {
              setStatus('This browser blocked access to saved data.');
            }
          }}
        >
          <Download size={18} aria-hidden="true" /> Download my canvases
        </button>
      </div>
      <details className="error-details">
        <summary>Error details</summary>
        <pre>{details}</pre>
        <button
          type="button"
          className="auth-text-button"
          onClick={() =>
            void navigator.clipboard
              ?.writeText(details)
              .then(() => setStatus('Error details copied.'))
              .catch(() => setStatus('Copy failed. Select the text instead.'))
          }
        >
          <Copy size={16} aria-hidden="true" /> Copy details
        </button>
      </details>
      {status && (
        <p className="auth-notice" role="status">
          {status}
        </p>
      )}
    </ErrorFrame>
  );
}

/** Last-resort boundary around the whole app: a render error shows CrashPage, not a blank page. */
export class AppErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('BranchBoard crashed', error, info.componentStack);
  }
  render() {
    return this.state.error ? <CrashPage error={this.state.error} /> : this.props.children;
  }
}

/**
 * Test-only crash trigger: Playwright's hosted build sets VITE_E2E_CRASH_HOOK, so `?crash-test`
 * can prove the boundary works. Production builds never define it.
 */
export function CrashTestHook() {
  if (
    import.meta.env.VITE_E2E_CRASH_HOOK === '1' &&
    new URLSearchParams(window.location.search).has('crash-test')
  )
    throw new Error('Crash test requested');
  return null;
}
