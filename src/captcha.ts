import { turnstileSiteKey } from './hostedMode';

type Turnstile = {
  render: (
    el: HTMLElement,
    options: {
      sitekey: string;
      appearance: 'always' | 'interaction-only';
      callback: (token: string) => void;
      'error-callback': () => void;
      'timeout-callback': () => void;
    },
  ) => string;
  remove: (id: string) => void;
};
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

let loading: Promise<Turnstile> | null = null;
function loadTurnstile(): Promise<Turnstile> {
  loading ??= new Promise((resolve, reject) => {
    if (window.turnstile) return resolve(window.turnstile);
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.onload = () =>
      window.turnstile ? resolve(window.turnstile) : reject(new Error('Captcha did not load.'));
    script.onerror = () => {
      loading = null;
      reject(new Error('The captcha could not load. Check your connection and try again.'));
    };
    document.head.append(script);
  });
  return loading;
}

/**
 * A Turnstile token for Supabase's captcha check, or undefined when no site key is configured.
 * The widget is invisible unless Cloudflare needs the person to prove something, in which case
 * it shows centred over the page until solved.
 */
export async function captchaToken(): Promise<string | undefined> {
  if (!turnstileSiteKey) return undefined;
  const turnstile = await loadTurnstile();
  const host = document.createElement('div');
  host.setAttribute('aria-label', 'Captcha');
  host.style.cssText =
    'position:fixed;inset:auto 0 24px;display:flex;justify-content:center;z-index:2000';
  document.body.append(host);
  let id = '';
  try {
    return await new Promise<string>((resolve, reject) => {
      // Never leave the person waiting in silence: Cloudflare retries some failures forever.
      const timer = setTimeout(
        () =>
          reject(
            new Error(
              'The captcha did not finish. Check that this site is allowed in the Turnstile widget, then try again.',
            ),
          ),
        20_000,
      );
      const done =
        <T>(fn: (value: T) => void) =>
        (value: T) => {
          clearTimeout(timer);
          fn(value);
        };
      id = turnstile.render(host, {
        sitekey: turnstileSiteKey,
        appearance: 'always',
        callback: done(resolve),
        'error-callback': () =>
          done(reject)(new Error('The captcha check failed. Please try again.')),
        'timeout-callback': () =>
          done(reject)(new Error('The captcha check expired. Please try again.')),
      });
    });
  } finally {
    if (id) turnstile.remove(id);
    host.remove();
  }
}
