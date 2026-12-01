import type { Page, Route } from '@playwright/test';

/** The fake project the hosted Playwright server is built against (see playwright.config.ts). */
export const SUPABASE = 'https://bbtest.supabase.co';
export const USER = { id: '6f1c2e8a-1111-4222-8333-944455556666', email: 'ada@example.com' };

export const GUEST = { id: '0a0a0a0a-2222-4333-8444-955566667777' };
type Row = { id: string; data: unknown; position: number; revision: number };
const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS',
  'access-control-expose-headers': 'content-range',
};
const authUser = (guest: boolean) => ({
  id: guest ? GUEST.id : USER.id,
  ...(guest ? {} : { email: USER.email }),
  aud: 'authenticated',
  role: 'authenticated',
  is_anonymous: guest,
  app_metadata: guest ? { provider: 'anonymous', providers: [] } : { provider: 'github' },
  user_metadata: {},
  identities: guest
    ? []
    : [
        {
          identity_id: 'gh-1',
          id: '1001',
          user_id: USER.id,
          provider: 'github',
          identity_data: { email: USER.email },
          created_at: '2026-11-30T10:00:00Z',
        },
      ],
  created_at: '2026-11-30T10:00:00Z',
});
const session = (guest: boolean) => {
  const now = Math.floor(Date.now() / 1000);
  return {
    access_token: 'test-access-token-for-playwright-only',
    refresh_token: 'test-refresh',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: now + 3600,
    user: authUser(guest),
  };
};

/**
 * An in-browser stand-in for Supabase: a signed-in session in localStorage, and just enough of
 * Auth and PostgREST (boards, workspace_meta) for sign-in, sync and sign-out. No network, no
 * real OAuth. `api` decides how /api/* answers (401 paths, provider config).
 */
export async function fakeSupabase(
  page: Page,
  options: {
    signedIn?: boolean | 'guest';
    boards?: Row[];
    api?: (route: Route) => Promise<void>;
    /** Email sign-in answers "email not confirmed". */
    unconfirmed?: boolean;
  } = {},
) {
  const state = {
    boards: [...(options.boards ?? [])],
    meta: null as null | { current_id: string | null; organization: unknown; revision: number },
    authorizeUrl: '',
    loggedOut: false,
    logoutScope: '',
    auth: [] as { method: string; path: string; body: unknown }[],
    deleted: false,
  };
  if (options.signedIn !== false)
    await page.addInitScript(
      ({ value }) => {
        if (sessionStorage.getItem('bb-test-signed-out')) return;
        if (!localStorage.getItem('sb-bbtest-auth-token'))
          localStorage.setItem('sb-bbtest-auth-token', JSON.stringify(value));
      },
      { value: session(options.signedIn === 'guest') },
    );
  await page.route(`${SUPABASE}/auth/v1/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/auth/v1', '');
    const method = request.method();
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const body = (() => {
      try {
        return request.postDataJSON();
      } catch {
        return null;
      }
    })();
    state.auth.push({ method, path, body });
    const reply = (status: number, json?: unknown) =>
      route.fulfill({ status, headers: cors, ...(json === undefined ? {} : { json }) });
    const fail = (status: number, code: string) =>
      reply(status, { code: status, error_code: code, msg: code });
    if (path === '/authorize') {
      state.authorizeUrl = request.url();
      return route.fulfill({ contentType: 'text/html', body: '<p>Provider sign-in page</p>' });
    }
    if (path === '/logout') {
      state.loggedOut = true;
      state.logoutScope = url.searchParams.get('scope') ?? 'global';
      return reply(204);
    }
    if (path === '/signup') {
      if (!body?.email) return reply(200, session(true)); // anonymous sign-in
      return reply(200, { ...authUser(false), email: body.email, confirmation_sent_at: 'now' });
    }
    if (path === '/token') {
      if (url.searchParams.get('grant_type') !== 'password') return fail(400, 'invalid_grant');
      if (options.unconfirmed) return fail(400, 'email_not_confirmed');
      return reply(200, session(false));
    }
    if (path === '/user' && method === 'GET')
      return reply(200, authUser(options.signedIn === 'guest'));
    if (path === '/user' && method === 'PUT') {
      const { data, password: _password, ...rest } = body ?? {};
      const user = authUser(options.signedIn === 'guest');
      return reply(200, { ...user, ...rest, user_metadata: { ...user.user_metadata, ...data } });
    }
    if (path === '/user/identities/authorize')
      return reply(200, {
        url: `${SUPABASE}/auth/v1/authorize?provider=${url.searchParams.get('provider')}&link=1`,
      });
    return reply(404, { message: 'not mocked' });
  });
  await page.route(`${SUPABASE}/rest/v1/**`, async (original) => {
    const request = original.request();
    // Cross-origin like the real thing: allow the app's origin and expose the count header.
    if (request.method() === 'OPTIONS') return original.fulfill({ status: 204, headers: cors });
    const route = {
      fulfill: (response: { status?: number; json?: unknown; headers?: Record<string, string> }) =>
        original.fulfill({ ...response, headers: { ...cors, ...response.headers } }),
    };
    const url = new URL(request.url());
    const table = url.pathname.split('/').pop();
    const method = request.method();
    const eq = (key: string) => url.searchParams.get(key)?.replace(/^eq\./, '');
    if (table === 'boards') {
      if (method === 'HEAD')
        return route.fulfill({
          status: 200,
          headers: { 'content-range': `*/${state.boards.length}` },
        });
      if (method === 'GET') {
        const ids = url.searchParams
          .get('id')
          ?.match(/^in\.\((.*)\)$/)?.[1]
          .split(',');
        const rows = state.boards.filter(
          (b) => !ids || ids.includes(`"${b.id}"`) || ids.includes(b.id),
        );
        return route.fulfill({ json: rows });
      }
      if (method === 'POST') {
        const body = request.postDataJSON();
        const row = { id: body.id, data: body.data, position: body.position, revision: 1 };
        state.boards.push(row);
        return route.fulfill({ status: 201, json: [{ revision: 1 }] });
      }
      if (method === 'PATCH') {
        const row = state.boards.find(
          (b) => b.id === eq('id') && String(b.revision) === eq('revision'),
        );
        if (!row) return route.fulfill({ json: [] });
        Object.assign(row, request.postDataJSON(), { revision: row.revision + 1 });
        return route.fulfill({ json: [{ revision: row.revision }] });
      }
      if (method === 'DELETE') {
        state.boards = state.boards.filter((b) => b.id !== eq('id'));
        return route.fulfill({ json: [{ id: eq('id') }] });
      }
    }
    if (table === 'workspace_meta') {
      if (method === 'GET') {
        const object = request.headers()['accept']?.includes('vnd.pgrst.object');
        if (object && !state.meta)
          return route.fulfill({ status: 406, json: { code: 'PGRST116' } });
        return route.fulfill({ json: object ? state.meta : state.meta ? [state.meta] : [] });
      }
      if (method === 'POST') {
        const body = request.postDataJSON();
        state.meta = {
          current_id: body.current_id,
          organization: body.organization,
          revision: (state.meta?.revision ?? 0) + 1,
        };
        const object = request.headers()['accept']?.includes('vnd.pgrst.object');
        return route.fulfill({
          status: 201,
          json: object ? { revision: state.meta.revision } : [{ revision: state.meta.revision }],
        });
      }
    }
    return route.fulfill({ status: 404, json: { message: `unmocked ${method} ${table}` } });
  });
  await page.route('**/api/**', async (route) => {
    if (options.api) return options.api(route);
    const path = new URL(route.request().url()).pathname;
    const auth = route.request().headers()['authorization'];
    if (auth !== 'Bearer test-access-token-for-playwright-only')
      return route.fulfill({
        status: 401,
        json: { error: 'Sign in to continue.', code: 'signed_out' },
      });
    if (path === '/api/config') return route.fulfill({ json: hostedConfig });
    if (path === '/api/account' && route.request().method() === 'DELETE') {
      state.deleted = true;
      return route.fulfill({ json: { deleted: true } });
    }
    if (path.startsWith('/api/models/catalog'))
      return route.fulfill({ json: { version: 2, providers: {} } });
    return route.fulfill({ status: 404, json: { error: 'API endpoint not found.' } });
  });
  return state;
}

export const hostedConfig = {
  mode: 'hosted',
  configured: false,
  model: 'gpt-4o-mini',
  providers: [
    {
      id: 'openai',
      name: 'OpenAI',
      configured: false,
      hasKey: false,
      baseURL: 'https://api.openai.com/v1',
      models: ['gpt-4o-mini'],
      extraModels: [],
      defaultModel: 'gpt-4o-mini',
    },
    {
      id: 'ollama',
      name: 'Ollama',
      configured: false,
      hasKey: false,
      baseURL: '',
      models: [],
      extraModels: [],
      defaultModel: '',
      localOnly: true,
    },
  ],
};
