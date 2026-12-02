import express from 'express';
import { waitUntil } from '@vercel/functions';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isProviderId, type ProviderId } from '../src/providers.js';
import { bearerToken, type AuthUser } from './auth.js';
import { assertPublicEndpoint } from './egress.js';
import { createRateLimiter, defaultLimits, type LimitName, type Limits } from './rateLimit.js';
import type { HostedServices, Lease, LeaseKind } from './hosted.js';
import { publicModelCatalog, type CatalogOptions } from './modelCatalog.js';
import {
  fetchModels,
  hostedRegistry,
  providerRegistry,
  safeProviderError,
  streamChat,
  userEndpointProviders,
  type ProviderOptions,
  type Registry,
} from './providers.js';

/** Hostnames that always resolve to this machine. Anything else may be DNS rebinding. */
const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]']);
function hostnameOf(host: string | undefined) {
  if (!host) return undefined;
  try {
    return new URL(`http://${host}`).hostname.toLowerCase();
  } catch {
    return undefined;
  }
}

export type AppOptions = ProviderOptions & {
  catalog?: CatalogOptions;
  allowedHosts?: string[];
  /**
   * Hosted mode (Vercel + Supabase): every API route needs a verified Supabase session, provider
   * settings are per user and encrypted, Ollama is unavailable and user-chosen endpoints must
   * be public HTTPS. Without it the server is the single-user local app.
   */
  hosted?: HostedServices & { checkEndpoint?: (baseURL: string) => Promise<void> };
  /** Hosted-mode request limits; override pieces of the defaults (tests use small numbers). */
  rateLimits?: Partial<Limits>;
};

type Session = { user: AuthUser; token: string };

export function createApp(options: AppOptions = {}) {
  const app = express();
  const hosted = options.hosted;
  const allowedHosts = new Set([
    ...loopbackHosts,
    ...(options.allowedHosts ?? []).map((host) => host.trim().toLowerCase()).filter(Boolean),
  ]);
  const isAllowedHost = (host: string | undefined) => {
    const name = hostnameOf(host);
    return Boolean(name && (allowedHosts.has(name) || name.endsWith('.localhost')));
  };
  app.disable('x-powered-by');
  // Behind Vercel's proxy the client address is the last forwarded hop; without this every
  // visitor would share one address and one rate-limit bucket.
  if (hosted) app.set('trust proxy', 1);
  const limits: Limits = { ...defaultLimits, ...options.rateLimits };
  const limiters = Object.fromEntries(
    (Object.keys(limits) as LimitName[]).map((name) => [name, createRateLimiter(limits[name])]),
  ) as Record<LimitName, ReturnType<typeof createRateLimiter>>;
  const tooMany = (res: express.Response, retryAfterSeconds: number) => {
    res.setHeader('Retry-After', String(retryAfterSeconds));
    res.status(429).json({
      error: `Too many requests. Please wait ${retryAfterSeconds} seconds and try again.`,
      code: 'rate_limited',
    });
  };
  app.use(express.json({ limit: '2mb' }));
  // Never send credentials to the browser. Local mode has one registry for its one user;
  // hosted mode loads each signed-in user's own registry per request.
  const localRegistry = hosted ? undefined : providerRegistry(options);
  const checkEndpoint = hosted?.checkEndpoint ?? ((url: string) => assertPublicEndpoint(url));
  const discoveredByUser = new Map<string, Map<ProviderId, string[]>>();
  const discoveredFor = (userId: string) => {
    let entry = discoveredByUser.get(userId);
    if (!entry) {
      // A small per-instance cache; dropping it only costs a re-discovery.
      if (discoveredByUser.size >= 1000) discoveredByUser.clear();
      entry = new Map();
      discoveredByUser.set(userId, entry);
    }
    return entry;
  };
  const catalog = publicModelCatalog(options.catalog);
  const redirect: RequestRedirect = hosted ? 'error' : 'follow';

  app.use('/api', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    // An Origin that matches Host proves nothing under DNS rebinding (attacker.example can
    // resolve to 127.0.0.1), so the Host itself must be one this server answers to.
    if (!isAllowedHost(req.get('host'))) {
      res.status(403).json({
        error: 'Requests must use localhost. Add other hostnames to BRANCHBOARD_ALLOWED_HOSTS.',
      });
      return;
    }
    const origin = req.get('origin');
    let originHost: string | undefined;
    try {
      originHost = origin ? new URL(origin).host : undefined;
    } catch {
      originHost = '';
    }
    if (origin && originHost !== req.get('host')) {
      res.status(403).json({ error: 'Cross-origin requests are not allowed.' });
      return;
    }
    if (!hosted) {
      next();
      return;
    }
    // Cheap flood guard first: it runs before any token is parsed or verified.
    const flood = limiters.ip.hit(req.ip ?? 'unknown');
    if (!flood.ok) {
      tooMany(res, flood.retryAfterSeconds);
      return;
    }
    const token = bearerToken(req.get('authorization'));
    if (!token) {
      res.status(401).json({ error: 'Sign in to continue.', code: 'signed_out' });
      return;
    }
    try {
      const user = await hosted.verify(token);
      res.locals.session = { user, token } satisfies Session;
    } catch {
      res.status(401).json({ error: 'Your session expired. Sign in again.', code: 'expired' });
      return;
    }
    const account = limiters.user.hit((res.locals.session as Session).user.id);
    if (!account.ok) {
      tooMany(res, account.retryAfterSeconds);
      return;
    }
    next();
  });
  /** Per-account limit for one expensive route (hosted mode only; local mode has one user). */
  const throttle =
    (name: Exclude<LimitName, 'ip' | 'user'>): express.RequestHandler =>
    (_req, res, next) => {
      if (!hosted) {
        next();
        return;
      }
      const verdict = limiters[name].hit((res.locals.session as Session).user.id);
      if (verdict.ok) next();
      else tooMany(res, verdict.retryAfterSeconds);
    };

  const session = (res: express.Response) => res.locals.session as Session;
  const registryFor = async (res: express.Response): Promise<Registry> => {
    if (localRegistry) return localRegistry;
    const { user, token } = session(res);
    return hostedRegistry(hosted!.credentials(user, token), discoveredFor(user.id), checkEndpoint);
  };
  /** Outbound requests to a user-chosen endpoint are re-checked at use time in hosted mode. */
  const checkOutbound = async (id: ProviderId, baseURL: string) => {
    if (hosted && userEndpointProviders.includes(id)) await checkEndpoint(baseURL);
  };
  let active = 0;
  let testing = false;
  const acquire = async (res: express.Response, kind: LeaseKind, seconds: number) => {
    if (hosted) {
      const { user, token } = session(res);
      return hosted.lease(user, token, kind, seconds);
    }
    if (active >= 5 || (kind === 'test' && testing)) return null;
    active++;
    if (kind === 'test') testing = true;
    return {
      async release() {
        active--;
        if (kind === 'test') testing = false;
      },
    } satisfies Lease;
  };
  /**
   * Release a lease once, when the response ends for any reason. On Vercel, work after the
   * response (or after a cancelled request) only completes inside waitUntil, so the release is
   * registered there as soon as the lease exists; lease expiry is the backstop if it never runs.
   */
  const hold = (res: express.Response, lease: Lease) => {
    let released: Promise<void> | undefined;
    const release = () => (released ??= lease.release().catch(() => {}));
    const ended = new Promise<void>((resolve) => {
      res.once('close', resolve);
      res.once('finish', resolve);
    });
    waitUntil(ended.then(release));
    return release;
  };
  const unavailable = (res: express.Response) => {
    if (!res.headersSent)
      res.status(502).json({ error: 'Unable to load your provider settings. Please retry.' });
  };

  app.get('/api/session', (_req, res) => {
    if (!hosted) {
      res.json({ mode: 'local', user: null });
      return;
    }
    const { id, email, anonymous } = session(res).user;
    res.json({ mode: 'hosted', user: { id, email, anonymous } });
  });
  // Deletes the signed-in user (never anyone else): their keys, canvases and leases cascade.
  app.delete('/api/account', throttle('account'), async (_req, res) => {
    if (!hosted) {
      res.status(404).json({ error: 'There are no accounts when BranchBoard runs locally.' });
      return;
    }
    if (!hosted.deleteUser) {
      res.status(503).json({ error: 'Account deletion is not configured on this server yet.' });
      return;
    }
    try {
      await hosted.deleteUser(session(res).user.id);
      res.json({ deleted: true });
    } catch {
      res.status(502).json({ error: 'The account could not be deleted. Please retry.' });
    }
  });
  app.get('/api/config', async (_req, res) => {
    let registry: Registry;
    try {
      registry = await registryFor(res);
    } catch {
      unavailable(res);
      return;
    }
    res.json(registry.publicConfig());
  });
  app.get('/api/models/catalog', async (req, res) => {
    res.json(await catalog.get(req.query.refresh === '1'));
  });
  app.post('/api/config', throttle('config'), async (req, res) => {
    // Accept the old OpenAI-only payload for existing local clients.
    const id = req.body?.provider ?? 'openai';
    if (!isProviderId(id)) {
      res.status(400).json({ error: 'Unknown AI provider.' });
      return;
    }
    if (!req.body?.provider && !req.body?.apiKey?.trim()) {
      res.status(400).json({ error: 'Enter a valid API key.' });
      return;
    }
    let registry: Registry;
    try {
      registry = await registryFor(res);
    } catch {
      unavailable(res);
      return;
    }
    const { provider: _provider, ...patch } = req.body;
    try {
      await registry.update(id, patch);
      res.json(registry.publicConfig());
    } catch (error) {
      res
        .status(400)
        .json({ error: error instanceof Error ? error.message : 'Unable to save settings.' });
    }
  });
  app.get('/api/providers/:provider/models', throttle('discovery'), async (req, res) => {
    const id = req.params.provider;
    if (!isProviderId(id)) {
      res.status(400).json({ error: 'Unknown AI provider.' });
      return;
    }
    if (hosted && id === 'ollama') {
      res.status(404).json({ error: 'Ollama is only available when BranchBoard runs locally.' });
      return;
    }
    let registry: Registry;
    try {
      registry = await registryFor(res);
    } catch {
      unavailable(res);
      return;
    }
    if (!registry.ready(id)) {
      res.status(401).json({ error: 'Add API key in settings' });
      return;
    }
    const config = registry.get(id);
    const controller = new AbortController();
    res.on('close', () => controller.abort());
    const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 15_000);
    try {
      await checkOutbound(id, config.baseURL);
      const models = await fetchModels(id, config, controller.signal, config.baseURL, redirect);
      // Do not cache a response for settings which changed during the request.
      if (JSON.stringify(config) === JSON.stringify(await registry.fresh(id)))
        registry.discover(id, models);
      res.json({ models });
    } catch (error) {
      if (!res.destroyed)
        res.status(502).json({
          error: controller.signal.aborted
            ? 'Model discovery timed out.'
            : safeProviderError(error, config),
        });
    } finally {
      clearTimeout(timeout);
    }
  });
  app.post('/api/providers/ollama/test', async (req, res) => {
    if (hosted) {
      // The server would fetch a user-supplied URL: never allowed when hosted.
      res.status(404).json({ error: 'Ollama is only available when BranchBoard runs locally.' });
      return;
    }
    // Validate the draft URL without changing saved settings.
    const baseURL = req.body?.baseURL;
    try {
      if (typeof baseURL !== 'string' || baseURL.length > 2048)
        throw new Error('Enter a valid Ollama base URL.');
      const url = new URL(baseURL);
      if (
        !['http:', 'https:'].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.search ||
        url.hash
      )
        throw new Error('Enter an HTTP(S) base URL without credentials, query, or fragment.');
      const controller = new AbortController();
      res.on('close', () => controller.abort());
      const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 10_000);
      try {
        const models = await fetchModels(
          'ollama',
          localRegistry!.get('ollama'),
          controller.signal,
          baseURL.replace(/\/+$/, ''),
        );
        res.json({ connected: true, models });
      } finally {
        clearTimeout(timeout);
      }
    } catch {
      if (!res.destroyed)
        res.status(502).json({
          error: 'Unable to connect to Ollama. Check the base URL and that Ollama is running.',
        });
    }
  });
  app.post('/api/providers/:provider/test-model', throttle('test'), async (req, res) => {
    const id = req.params.provider;
    const model = req.body?.model;
    if (
      !isProviderId(id) ||
      typeof model !== 'string' ||
      !model.trim() ||
      model.length > 512 ||
      /[\r\n\0]/.test(model) ||
      Object.keys(req.body).some((key) => key !== 'model')
    ) {
      res
        .status(400)
        .json({ error: 'Choose a provider and exact model ID. Only a model ID is accepted.' });
      return;
    }
    let registry: Registry;
    try {
      registry = await registryFor(res);
    } catch {
      unavailable(res);
      return;
    }
    if (!registry.ready(id)) {
      res.status(401).json({ error: 'Save this provider’s settings before testing.' });
      return;
    }
    const timeoutMs = options.timeoutMs ?? 30_000;
    let lease: Lease | null;
    try {
      lease = await acquire(res, 'test', Math.ceil(timeoutMs / 1000) + 30);
    } catch {
      unavailable(res);
      return;
    }
    if (!lease) {
      res
        .status(429)
        .json({ error: 'Another model test or too many conversations are running. Please wait.' });
      return;
    }
    const release = hold(res, lease);
    const config = registry.get(id);
    const controller = new AbortController();
    const started = Date.now();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    res.on('close', () => controller.abort());
    try {
      await checkOutbound(id, config.baseURL);
      let text = '';
      for await (const token of streamChat(
        id,
        config,
        model.trim(),
        [
          {
            role: 'user',
            content: 'Reply with one short sentence confirming you can respond. Do not use tools.',
          },
        ],
        controller.signal,
        { maxOutputTokens: 128, redirect },
      )) {
        text += token;
        if (text.length > 4096) {
          controller.abort();
          throw new Error('The model exceeded the test response limit. The test was stopped.');
        }
      }
      if (controller.signal.aborted) throw new Error('The model test was stopped.');
      if (!text.trim())
        throw new Error(
          'The model completed without a text response. Compatibility has not been confirmed.',
        );
      if (JSON.stringify(config) !== JSON.stringify(await registry.fresh(id)))
        throw new Error(
          'Provider settings changed during this test. Test the current settings again.',
        );
      if (!res.destroyed)
        res.json({
          provider: id,
          model: model.trim(),
          text: text.trim(),
          elapsedMs: Date.now() - started,
          status: 'passed',
        });
    } catch (error) {
      if (!res.destroyed)
        res.status(502).json({
          error: controller.signal.aborted
            ? 'The model test was stopped or timed out. It may still incur provider charges.'
            : safeProviderError(error, config),
          elapsedMs: Date.now() - started,
        });
    } finally {
      clearTimeout(timeout);
      void release();
    }
  });
  app.post('/api/chat', throttle('chat'), async (req, res) => {
    const provider = req.body?.provider ?? 'openai';
    if (!isProviderId(provider)) {
      res.status(400).json({ error: 'Unknown AI provider.' });
      return;
    }
    let registry: Registry;
    try {
      registry = await registryFor(res);
    } catch {
      unavailable(res);
      return;
    }
    const config = registry.get(provider);
    const model = req.body?.model ?? config.model;
    if (typeof model !== 'string' || !model.trim() || model.length > 512 || /[\r\n]/.test(model)) {
      res.status(400).json({ error: 'Select a valid model in this node.' });
      return;
    }
    if (!registry.ready(provider)) {
      res
        .status(401)
        .json({ error: 'Configure this provider in AI settings to start a conversation.' });
      return;
    }
    const messages = req.body.messages;
    if (
      !Array.isArray(messages) ||
      !messages.length ||
      messages.length > 500 ||
      !messages.every(
        (m) =>
          m &&
          ['user', 'assistant', 'system'].includes(m.role) &&
          typeof m.content === 'string' &&
          m.content.length <= 100_000,
      )
    ) {
      res.status(400).json({ error: 'Invalid conversation. Use up to 500 text messages.' });
      return;
    }
    const timeoutMs = options.timeoutMs ?? 180_000;
    let lease: Lease | null;
    try {
      lease = await acquire(res, 'chat', Math.ceil(timeoutMs / 1000) + 30);
    } catch {
      unavailable(res);
      return;
    }
    if (!lease) {
      res.status(429).json({ error: 'Five conversations are already streaming. Please wait.' });
      return;
    }
    const release = hold(res, lease);
    const controller = new AbortController();
    res.on('close', () => controller.abort());
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      await checkOutbound(provider, config.baseURL);
      const emit = (data: object) => {
        if (!res.headersSent) {
          res.setHeader('Content-Type', 'text/event-stream');
          res.setHeader('X-Accel-Buffering', 'no');
          res.flushHeaders();
        }
        res.write(`data: ${JSON.stringify(data)}\n\n`);
      };
      for await (const token of streamChat(provider, config, model, messages, controller.signal, {
        onUsage: (usage) => emit({ usage }),
        redirect,
      }))
        emit({ token });
      emit({ done: true });
      res.end();
    } catch (error) {
      if (res.destroyed) return;
      const message = controller.signal.aborted
        ? 'The request timed out. Please retry.'
        : safeProviderError(error, config);
      if (res.headersSent) {
        res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
        res.end();
      } else {
        const status = (error as { status?: number }).status;
        res
          .status(status && status >= 400 && status <= 599 ? status : 502)
          .json({ error: message });
      }
    } finally {
      clearTimeout(timeout);
      void release();
    }
  });
  app.use('/api', (_req, res) => res.status(404).json({ error: 'API endpoint not found.' }));
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  app.use(express.static(path.join(root, 'dist')));
  app.get('/{*path}', (_req, res) => res.sendFile(path.join(root, 'dist/index.html')));
  app.use(
    (error: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      res.status(400).json({ error: error.message || 'Invalid request.' });
    },
  );
  return app;
}
