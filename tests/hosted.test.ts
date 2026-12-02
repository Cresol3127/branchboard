import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { randomBytes } from 'node:crypto';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair, type JWK } from 'jose';
import { createApp } from '../server/app';
import { bearerToken, supabaseVerifier, type AuthUser } from '../server/auth';
import { assertPublicEndpoint, isPublicAddress } from '../server/egress';
import type { HostedServices, Lease } from '../server/hosted';
import { hostedEnv, vercelHosts } from '../server/hosted';
import { keyCipher } from '../server/secrets';
import type { ProviderConfig } from '../server/providers';
import { appOptions, serverMode } from '../server/config';
import { sseData } from '../server/stream';
import type { ProviderId } from '../src/providers';

const SUPABASE = 'https://testref.supabase.co';
const ISSUER = `${SUPABASE}/auth/v1`;
const ALICE = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'alice@example.com',
  anonymous: false,
};
const BOB = {
  id: '22222222-2222-4222-8222-222222222222',
  email: 'bob@example.com',
  anonymous: false,
};
const GUEST = { id: '33333333-3333-4333-8333-333333333333', email: '', anonymous: true };

let privateKey: CryptoKey;
let jwks: ReturnType<typeof createLocalJWKSet>;
let otherKey: CryptoKey;
beforeAll(async () => {
  const pair = await generateKeyPair('ES256', { extractable: true });
  privateKey = pair.privateKey;
  const jwk: JWK = { ...(await exportJWK(pair.publicKey)), kid: 'test', alg: 'ES256' };
  jwks = createLocalJWKSet({ keys: [jwk] });
  otherKey = (await generateKeyPair('ES256')).privateKey;
});

async function token(
  user: { id: string; email: string },
  overrides: { iss?: string; aud?: string; exp?: number; role?: string; key?: CryptoKey } = {},
) {
  return new SignJWT({
    ...(user.email ? { email: user.email } : {}),
    role: overrides.role ?? 'authenticated',
    is_anonymous: (user as { anonymous?: boolean }).anonymous === true,
  })
    .setProtectedHeader({ alg: 'ES256', kid: 'test' })
    .setSubject(user.id)
    .setIssuer(overrides.iss ?? ISSUER)
    .setAudience(overrides.aud ?? 'authenticated')
    .setIssuedAt()
    .setExpirationTime(overrides.exp ?? Math.floor(Date.now() / 1000) + 600)
    .sign(overrides.key ?? privateKey);
}

/**
 * In-memory stand-in for the Supabase rows. It stores exactly what the real store stores
 * (sealed keys bound to user and provider) and enforces ownership the way RLS does: every
 * access is scoped to the user whose verified token made the request.
 */
function fakeServices(cipherKey = randomBytes(32).toString('base64')) {
  const cipher = keyCipher(cipherKey);
  const rows = new Map<
    string,
    Map<ProviderId, Omit<ProviderConfig, 'apiKey'> & { secret: string }>
  >();
  const leases = new Map<string, { kind: string }[]>();
  const deleted: string[] = [];
  const services: HostedServices = {
    async deleteUser(userId) {
      deleted.push(userId);
      rows.delete(userId);
    },
    verify: supabaseVerifier(SUPABASE, jwks),
    credentials: (user: AuthUser) => ({
      async load() {
        const own = rows.get(user.id) ?? new Map();
        return Object.fromEntries(
          [...own].map(([id, row]) => [
            id,
            {
              apiKey: cipher.open(row.secret, `${user.id}:${id}`),
              baseURL: row.baseURL,
              model: row.model,
              models: row.models,
            },
          ]),
        );
      },
      async save(id, config) {
        const own = rows.get(user.id) ?? new Map();
        own.set(id, {
          secret: cipher.seal(config.apiKey, `${user.id}:${id}`),
          baseURL: config.baseURL,
          model: config.model,
          models: config.models,
        });
        rows.set(user.id, own);
      },
    }),
    async lease(user, _token, kind) {
      const own = leases.get(user.id) ?? [];
      if (own.length >= 5 || (kind === 'test' && own.some((l) => l.kind === 'test'))) return null;
      const entry = { kind };
      own.push(entry);
      leases.set(user.id, own);
      return {
        async release() {
          own.splice(own.indexOf(entry), 1);
        },
      } satisfies Lease;
    },
  };
  return { services, rows, leases, cipher, deleted };
}

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.closeAllConnections();
          server.close(() => resolve());
        }),
    ),
  );
});
async function listen(server: Server) {
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as { port: number }).port}`;
}
const call = (url: string, bearer?: string, body?: unknown, method = body ? 'POST' : 'GET') =>
  fetch(url, {
    method,
    headers: {
      ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

/** A local OpenAI-compatible upstream that streams two tokens, slowly when asked. */
async function upstream(delayMs = 0) {
  const seen: { authorization?: string }[] = [];
  const server = createServer((req, res) => {
    seen.push({ authorization: req.headers.authorization });
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const send = (data: unknown) => res.write(`data: ${JSON.stringify(data)}\n\n`);
    send({ choices: [{ delta: { content: 'Hel' } }] });
    setTimeout(() => {
      send({ choices: [{ delta: { content: 'lo' }, finish_reason: 'stop' }] });
      res.end('data: [DONE]\n\n');
    }, delayMs);
  });
  return { url: await listen(server), seen };
}

describe('Supabase token verification', () => {
  it('accepts a valid token and rejects missing, forged, expired and foreign tokens', async () => {
    const verify = supabaseVerifier(SUPABASE, jwks);
    await expect(verify(await token(ALICE))).resolves.toEqual(ALICE);
    await expect(verify(await token(ALICE, { key: otherKey }))).rejects.toThrow();
    await expect(
      verify(await token(ALICE, { exp: Math.floor(Date.now() / 1000) - 10 })),
    ).rejects.toThrow();
    await expect(verify(await token(ALICE, { aud: 'anon' }))).rejects.toThrow();
    await expect(
      verify(await token(ALICE, { iss: 'https://other.supabase.co/auth/v1' })),
    ).rejects.toThrow();
    await expect(verify(await token(ALICE, { role: 'anon' }))).rejects.toThrow();
    await expect(verify('not-a-jwt')).rejects.toThrow();
  });

  it('accepts guests (anonymous sign-in) and marks them', async () => {
    const verify = supabaseVerifier(SUPABASE, jwks);
    await expect(verify(await token(GUEST))).resolves.toEqual(GUEST);
  });

  it('reads only well-formed Bearer headers', () => {
    expect(bearerToken(undefined)).toBeUndefined();
    expect(bearerToken('Basic abc')).toBeUndefined();
    expect(bearerToken('Bearer short')).toBeUndefined();
    expect(bearerToken(`Bearer ${'a'.repeat(30)}`)).toBe('a'.repeat(30));
  });
});

describe('provider key encryption', () => {
  it('round-trips and binds ciphertext to its user and provider', () => {
    const cipher = keyCipher(randomBytes(32).toString('base64'));
    const sealed = cipher.seal('sk-secret-value', `${ALICE.id}:openai`);
    expect(sealed).toMatch(/^v1:/);
    expect(sealed).not.toContain('sk-secret-value');
    expect(cipher.open(sealed, `${ALICE.id}:openai`)).toBe('sk-secret-value');
    expect(() => cipher.open(sealed, `${BOB.id}:openai`)).toThrow();
    expect(() => cipher.open(sealed, `${ALICE.id}:anthropic`)).toThrow();
    const [v, iv, body] = sealed.split(':');
    const tampered = Buffer.from(body, 'base64');
    tampered[0] ^= 1;
    expect(() =>
      cipher.open(`${v}:${iv}:${tampered.toString('base64')}`, `${ALICE.id}:openai`),
    ).toThrow();
    expect(cipher.seal('', 'x')).toBe('');
  });

  it('uses a fresh IV for every seal and refuses a wrong key', () => {
    const cipher = keyCipher(randomBytes(32).toString('base64'));
    expect(cipher.seal('same', 'a')).not.toBe(cipher.seal('same', 'a'));
    const other = keyCipher(randomBytes(32).toString('base64'));
    expect(() => other.open(cipher.seal('same', 'a'), 'a')).toThrow();
    expect(() => keyCipher('too-short')).toThrow('32 random bytes');
    expect(() => keyCipher(undefined)).toThrow();
  });
});

describe('hosted egress guard', () => {
  it('classifies private, loopback, link-local and mapped addresses', () => {
    for (const address of [
      '127.0.0.1',
      '10.1.2.3',
      '172.16.0.1',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '::1',
      'fe80::1',
      'fd00::1',
      '::ffff:127.0.0.1',
    ])
      expect(isPublicAddress(address), address).toBe(false);
    for (const address of ['1.1.1.1', '8.8.8.8', '2606:4700:4700::1111'])
      expect(isPublicAddress(address), address).toBe(true);
  });

  it('requires HTTPS to hosts that resolve only to public addresses', async () => {
    const resolve = async (host: string) =>
      ({
        'api.example.com': ['93.184.216.34'],
        'sneaky.example.com': ['93.184.216.34', '10.0.0.5'],
      })[host] ?? [];
    await expect(
      assertPublicEndpoint('https://api.example.com/v1', resolve),
    ).resolves.toBeUndefined();
    for (const url of [
      'http://api.example.com',
      'https://sneaky.example.com',
      'https://localhost:8080',
      'https://127.0.0.1',
      'https://[::1]/v1',
      'https://unknown.example.com',
      'https://169.254.169.254/latest',
    ])
      await expect(assertPublicEndpoint(url, resolve), url).rejects.toThrow(
        'public HTTPS endpoint',
      );
  });
});

describe('hosted API', () => {
  const hostedApp = (services: HostedServices, extra = {}) =>
    createApp({ hosted: { ...services, checkEndpoint: async () => {} }, ...extra });

  it('returns 401 JSON on every API route without a valid session', async () => {
    const { services } = fakeServices();
    const url = await listen(createServer(hostedApp(services)));
    const expired = await token(ALICE, { exp: Math.floor(Date.now() / 1000) - 5 });
    for (const [path, body] of [
      ['/api/session'],
      ['/api/config'],
      ['/api/models/catalog'],
      ['/api/config', { provider: 'openai', apiKey: 'sk-x' }],
      ['/api/chat', { provider: 'openai', messages: [{ role: 'user', content: 'hi' }] }],
      ['/api/providers/openai/models'],
      ['/api/providers/openai/test-model', { model: 'gpt-4o-mini' }],
      ['/api/unknown'],
    ] as const) {
      const anonymous = await call(`${url}${path}`, undefined, body);
      expect(anonymous.status, path).toBe(401);
      expect(await anonymous.json()).toMatchObject({ code: 'signed_out' });
      const stale = await call(`${url}${path}`, expired, body);
      expect(stale.status, path).toBe(401);
      expect(await stale.json()).toMatchObject({ code: 'expired' });
    }
  });

  it('keeps each user’s keys separate, encrypted at rest and out of every response', async () => {
    const { services, rows } = fakeServices();
    const url = await listen(createServer(hostedApp(services)));
    const alice = await token(ALICE);
    const bob = await token(BOB);
    const saved = await call(`${url}/api/config`, alice, {
      provider: 'openai',
      apiKey: 'sk-alice-secret',
    });
    expect(saved.status).toBe(200);
    const savedText = await saved.text();
    expect(savedText).not.toContain('sk-alice-secret');
    expect(JSON.parse(savedText)).toMatchObject({ mode: 'hosted' });
    const aliceConfig = await (await call(`${url}/api/config`, alice)).json();
    expect(aliceConfig.providers.find((p: { id: string }) => p.id === 'openai')).toMatchObject({
      hasKey: true,
      configured: true,
    });
    const bobConfig = await (await call(`${url}/api/config`, bob)).json();
    expect(bobConfig.providers.find((p: { id: string }) => p.id === 'openai')).toMatchObject({
      hasKey: false,
      configured: false,
    });
    // At rest: only ciphertext, stored under Alice alone.
    expect([...rows.keys()]).toEqual([ALICE.id]);
    const stored = rows.get(ALICE.id)!.get('openai')!;
    expect(stored.secret).toMatch(/^v1:/);
    expect(JSON.stringify(stored)).not.toContain('sk-alice-secret');
    // Bob cannot use Alice's key.
    const chat = await call(`${url}/api/chat`, bob, {
      provider: 'openai',
      messages: [{ role: 'user', content: 'hi' }],
    });
    expect(chat.status).toBe(401);
    expect(await chat.json()).not.toHaveProperty('code');
  });

  it('pins built-in endpoints, hides Ollama and blocks private custom endpoints', async () => {
    const { services } = fakeServices();
    const url = await listen(
      createServer(
        createApp({
          hosted: {
            ...services,
            checkEndpoint: (u) => assertPublicEndpoint(u, async () => ['10.0.0.9']),
          },
        }),
      ),
    );
    const alice = await token(ALICE);
    const moved = await call(`${url}/api/config`, alice, {
      provider: 'openai',
      apiKey: 'sk-a',
      baseURL: 'https://evil.example/v1',
    });
    expect(moved.status).toBe(400);
    expect((await moved.json()).error).toContain('official endpoint');
    const ollama = await call(`${url}/api/config`, alice, {
      provider: 'ollama',
      baseURL: 'http://localhost:11434',
    });
    expect(ollama.status).toBe(400);
    const probe = await call(`${url}/api/providers/ollama/test`, alice, {
      baseURL: 'http://169.254.169.254',
    });
    expect(probe.status).toBe(404);
    expect((await call(`${url}/api/providers/ollama/models`, alice)).status).toBe(404);
    const custom = await call(`${url}/api/config`, alice, {
      provider: 'custom',
      apiKey: 'k',
      baseURL: 'https://internal.example/v1',
      model: 'm',
    });
    expect(custom.status).toBe(400);
    expect((await custom.json()).error).toContain('public HTTPS endpoint');
    const config = await (await call(`${url}/api/config`, alice)).json();
    expect(config.providers.find((p: { id: string }) => p.id === 'ollama')).toMatchObject({
      localOnly: true,
      configured: false,
    });
  });

  it('streams a chat to the signed-in user’s endpoint with their key', async () => {
    const { services } = fakeServices();
    const fake = await upstream();
    const url = await listen(createServer(hostedApp(services)));
    const alice = await token(ALICE);
    expect(
      (
        await call(`${url}/api/config`, alice, {
          provider: 'custom',
          apiKey: 'alice-key',
          baseURL: fake.url,
          model: 'm1',
        })
      ).status,
    ).toBe(200);
    const response = await call(`${url}/api/chat`, alice, {
      provider: 'custom',
      model: 'm1',
      messages: [{ role: 'user', content: 'hi' }],
    });
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const events = (await Array.fromAsync(sseData(response.body!))).map((raw) => JSON.parse(raw));
    expect(events).toEqual([{ token: 'Hel' }, { token: 'lo' }, { done: true }]);
    expect(fake.seen[0].authorization).toBe('Bearer alice-key');
  });

  it('limits concurrent streams per user, not across users', async () => {
    const { services, leases } = fakeServices();
    const fake = await upstream(400);
    const url = await listen(createServer(hostedApp(services)));
    const alice = await token(ALICE);
    const bob = await token(BOB);
    for (const user of [alice, bob])
      await call(`${url}/api/config`, user, {
        provider: 'custom',
        apiKey: 'k',
        baseURL: fake.url,
        model: 'm',
      });
    const body = { provider: 'custom', model: 'm', messages: [{ role: 'user', content: 'hi' }] };
    const running = await Promise.all(
      Array.from({ length: 5 }, () => call(`${url}/api/chat`, alice, body)),
    );
    expect(running.every((r) => r.status === 200)).toBe(true);
    const sixth = await call(`${url}/api/chat`, alice, body);
    expect(sixth.status).toBe(429);
    const other = await call(`${url}/api/chat`, bob, body);
    expect(other.status).toBe(200);
    await Promise.all([...running, other].map((r) => r.text()));
    await expect.poll(() => leases.get(ALICE.id)?.length).toBe(0);
  });

  it('releases the lease and aborts upstream when the browser disconnects', async () => {
    const { services, leases } = fakeServices();
    let closed = false;
    const slow = createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'x' } }] })}\n\n`);
      req.on('close', () => (closed = true));
    });
    const upstreamUrl = await listen(slow);
    const url = await listen(createServer(hostedApp(services)));
    const alice = await token(ALICE);
    await call(`${url}/api/config`, alice, {
      provider: 'custom',
      apiKey: 'k',
      baseURL: upstreamUrl,
      model: 'm',
    });
    const controller = new AbortController();
    const response = await fetch(`${url}/api/chat`, {
      method: 'POST',
      signal: controller.signal,
      headers: { Authorization: `Bearer ${alice}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: 'custom',
        model: 'm',
        messages: [{ role: 'user', content: 'hi' }],
      }),
    });
    const reader = response.body!.getReader();
    await reader.read();
    controller.abort();
    await expect.poll(() => closed).toBe(true);
    await expect.poll(() => leases.get(ALICE.id)?.length).toBe(0);
  });

  it('allows the Vercel deployment hosts and still refuses other hosts and origins', async () => {
    const { services } = fakeServices();
    const hosts = vercelHosts({
      VERCEL_URL: 'branchboard-abc-team.vercel.app',
      VERCEL_BRANCH_URL: 'branchboard-git-x-team.vercel.app',
      VERCEL_PROJECT_PRODUCTION_URL: 'branchboard.vercel.app',
    });
    expect(hosts).toEqual([
      'branchboard.vercel.app',
      'branchboard-git-x-team.vercel.app',
      'branchboard-abc-team.vercel.app',
    ]);
    const app = hostedApp(services, { allowedHosts: hosts });
    const url = await listen(createServer(app));
    const alice = await token(ALICE);
    const headers = (host: string, origin?: string) => ({
      Host: host,
      Authorization: `Bearer ${alice}`,
      ...(origin ? { Origin: origin } : {}),
    });
    const port = new URL(url).port;
    const { request } = await import('node:http');
    const status = (host: string, origin?: string) =>
      new Promise<number>((resolve) =>
        request(
          { host: '127.0.0.1', port, path: '/api/session', headers: headers(host, origin) },
          (res) => {
            res.resume();
            resolve(res.statusCode!);
          },
        ).end(),
      );
    expect(await status('branchboard.vercel.app')).toBe(200);
    expect(
      await status('branchboard-abc-team.vercel.app', 'https://branchboard-abc-team.vercel.app'),
    ).toBe(200);
    expect(await status('someone-else.vercel.app')).toBe(403);
    expect(await status('branchboard.vercel.app', 'https://evil.example')).toBe(403);
  });
});

describe('hosted rate limits', () => {
  const limited = (rateLimits: Record<string, { max: number; windowMs: number }>) => {
    const { services } = fakeServices();
    return createApp({ hosted: { ...services, checkEndpoint: async () => {} }, rateLimits });
  };

  it('answers 429 with Retry-After once one account exceeds a route limit', async () => {
    const url = await listen(createServer(limited({ config: { max: 2, windowMs: 60_000 } })));
    const alice = await token(ALICE);
    const bob = await token(BOB);
    const save = (bearer: string) =>
      call(`${url}/api/config`, bearer, { provider: 'openai', apiKey: 'sk-x' });
    expect((await save(alice)).status).not.toBe(429);
    expect((await save(alice)).status).not.toBe(429);
    const blocked = await save(alice);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(await blocked.json()).toMatchObject({ code: 'rate_limited' });
    // Another account is unaffected, and the account's other routes still answer.
    expect((await save(bob)).status).not.toBe(429);
    expect((await call(`${url}/api/session`, alice)).status).toBe(200);
  });

  it('limits every API request per account and per address before verifying tokens', async () => {
    const perUser = await listen(createServer(limited({ user: { max: 2, windowMs: 60_000 } })));
    const alice = await token(ALICE);
    expect((await call(`${perUser}/api/session`, alice)).status).toBe(200);
    expect((await call(`${perUser}/api/session`, alice)).status).toBe(200);
    expect((await call(`${perUser}/api/session`, alice)).status).toBe(429);

    const perIp = await listen(createServer(limited({ ip: { max: 2, windowMs: 60_000 } })));
    expect((await call(`${perIp}/api/session`, 'garbage')).status).toBe(401);
    expect((await call(`${perIp}/api/session`, 'garbage')).status).toBe(401);
    expect((await call(`${perIp}/api/session`, 'garbage')).status).toBe(429);
  });

  it('does not limit local mode', async () => {
    const url = await listen(
      createServer(createApp({ rateLimits: { user: { max: 1, windowMs: 60_000 } } })),
    );
    for (let i = 0; i < 5; i++) expect((await call(`${url}/api/config`)).status).toBe(200);
  });
});

describe('account deletion', () => {
  it('deletes only the signed-in caller, guests included, and needs a session', async () => {
    const { services, rows, deleted } = fakeServices();
    const url = await listen(
      createServer(createApp({ hosted: { ...services, checkEndpoint: async () => {} } })),
    );
    expect((await call(`${url}/api/account`, undefined, undefined, 'DELETE')).status).toBe(401);
    const alice = await token(ALICE);
    const bob = await token(BOB);
    await call(`${url}/api/config`, alice, { provider: 'openai', apiKey: 'sk-a' });
    await call(`${url}/api/config`, bob, { provider: 'openai', apiKey: 'sk-b' });
    const response = await call(`${url}/api/account`, alice, undefined, 'DELETE');
    expect(response.status).toBe(200);
    expect(deleted).toEqual([ALICE.id]);
    expect([...rows.keys()]).toEqual([BOB.id]);
    expect((await call(`${url}/api/account`, await token(GUEST), undefined, 'DELETE')).status).toBe(
      200,
    );
    expect(deleted).toEqual([ALICE.id, GUEST.id]);
    const session = await (await call(`${url}/api/session`, await token(GUEST))).json();
    expect(session.user).toMatchObject({ id: GUEST.id, anonymous: true });
  });

  it('answers 503 when no secret key is configured, and 404 in local mode', async () => {
    const { services } = fakeServices();
    const { deleteUser: _omit, ...withoutAdmin } = services;
    const hosted = await listen(
      createServer(createApp({ hosted: { ...withoutAdmin, checkEndpoint: async () => {} } })),
    );
    expect(
      (await call(`${hosted}/api/account`, await token(ALICE), undefined, 'DELETE')).status,
    ).toBe(503);
    const local = await listen(createServer(createApp()));
    expect((await call(`${local}/api/account`, undefined, undefined, 'DELETE')).status).toBe(404);
  });
});

describe('server configuration', () => {
  it('defaults to local mode and refuses incomplete hosted settings', () => {
    expect(serverMode({})).toBe('local');
    expect(() => serverMode({ BRANCHBOARD_MODE: 'cloud' })).toThrow();
    expect(appOptions({}).hosted).toBeUndefined();
    expect(() => appOptions({ BRANCHBOARD_MODE: 'hosted' })).toThrow('Hosted mode needs');
    expect(() =>
      hostedEnv({
        SUPABASE_URL: SUPABASE,
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x',
        BRANCHBOARD_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
        SUPABASE_SECRET_KEY: 'eyJ-legacy-service-role',
      }),
    ).toThrow('sb_secret_');
    expect(() =>
      hostedEnv({
        SUPABASE_URL: 'http://evil.example',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x',
        BRANCHBOARD_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
      }),
    ).toThrow('supabase.co');
    const options = appOptions({
      BRANCHBOARD_MODE: 'hosted',
      SUPABASE_URL: SUPABASE,
      SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x',
      BRANCHBOARD_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
      VERCEL_URL: 'branchboard-abc.vercel.app',
    });
    expect(options.hosted).toBeDefined();
    expect(options.allowedHosts).toContain('branchboard-abc.vercel.app');
    expect(options.configPath).toBeUndefined();
  });
});
