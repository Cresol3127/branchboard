import { createClient } from '@supabase/supabase-js';
import { isProviderId, type ProviderId } from '../src/providers.js';
import type { Database } from '../src/supabase.types.js';
import { supabaseVerifier, type AuthUser, type VerifyToken } from './auth.js';
import { keyCipher, type KeyCipher } from './secrets.js';
import type { CredentialStore, ProviderConfig } from './providers.js';

/** A per-request lease on one running model request; `release` must be called when it ends. */
export type Lease = { release(): Promise<void> };
export type LeaseKind = 'chat' | 'test';

/** Everything hosted mode needs per signed-in user. Tests inject fakes for all of it. */
export type HostedServices = {
  verify: VerifyToken;
  credentials(user: AuthUser, token: string): CredentialStore;
  /** Returns null when the user already has too many running requests. */
  lease(user: AuthUser, token: string, kind: LeaseKind, seconds: number): Promise<Lease | null>;
};

const aad = (userId: string, provider: ProviderId) => `${userId}:${provider}`;

function userClient(url: string, publishableKey: string, token: string) {
  // The user's own token goes to Supabase, so RLS is the isolation boundary for every query.
  return createClient<Database>(url, publishableKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export function supabaseCredentials(
  client: ReturnType<typeof userClient>,
  user: AuthUser,
  cipher: KeyCipher,
): CredentialStore {
  return {
    async load() {
      const { data, error } = await client
        .from('provider_credentials')
        .select('provider, secret, base_url, model, models');
      if (error) throw new Error('Unable to load your provider settings.');
      const result: Partial<Record<ProviderId, ProviderConfig>> = {};
      for (const row of data) {
        if (!isProviderId(row.provider)) continue;
        result[row.provider] = {
          apiKey: cipher.open(row.secret, aad(user.id, row.provider)),
          baseURL: row.base_url,
          model: row.model,
          models: Array.isArray(row.models)
            ? row.models.filter((m): m is string => typeof m === 'string')
            : [],
        };
      }
      return result;
    },
    async save(id, config) {
      const { error } = await client.from('provider_credentials').upsert(
        {
          user_id: user.id,
          provider: id,
          secret: cipher.seal(config.apiKey, aad(user.id, id)),
          base_url: config.baseURL,
          model: config.model,
          models: config.models,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,provider' },
      );
      if (error) throw new Error('Unable to save provider settings.');
    },
  };
}

export type HostedEnv = {
  supabaseUrl: string;
  publishableKey: string;
  encryptionKey: string;
};

/** Read hosted configuration from the environment, refusing to start when it is incomplete. */
export function hostedEnv(env: NodeJS.ProcessEnv = process.env): HostedEnv {
  const supabaseUrl = env.SUPABASE_URL?.trim() ?? '';
  const publishableKey = env.SUPABASE_PUBLISHABLE_KEY?.trim() ?? '';
  const encryptionKey = env.BRANCHBOARD_ENCRYPTION_KEY?.trim() ?? '';
  const missing = [
    !supabaseUrl && 'SUPABASE_URL',
    !publishableKey && 'SUPABASE_PUBLISHABLE_KEY',
    !encryptionKey && 'BRANCHBOARD_ENCRYPTION_KEY',
  ].filter(Boolean);
  if (missing.length) throw new Error(`Hosted mode needs ${missing.join(', ')}.`);
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(supabaseUrl.replace(/\/+$/, '')))
    throw new Error('SUPABASE_URL must be https://<project-ref>.supabase.co.');
  return { supabaseUrl: supabaseUrl.replace(/\/+$/, ''), publishableKey, encryptionKey };
}

export function supabaseServices(env: HostedEnv): HostedServices {
  const cipher = keyCipher(env.encryptionKey);
  return {
    verify: supabaseVerifier(env.supabaseUrl),
    credentials: (user, token) =>
      supabaseCredentials(userClient(env.supabaseUrl, env.publishableKey, token), user, cipher),
    async lease(_user, token, kind, seconds) {
      const client = userClient(env.supabaseUrl, env.publishableKey, token);
      const { data, error } = await client.rpc('acquire_stream_lease', {
        p_kind: kind,
        p_seconds: seconds,
      });
      if (error) throw new Error('Unable to start the request. Please retry.');
      if (!data) return null;
      return {
        async release() {
          await client.from('stream_leases').delete().eq('id', data);
        },
      };
    },
  };
}

/** Hostnames Vercel serves this deployment on (production, branch and deployment URLs). */
export function vercelHosts(env: NodeJS.ProcessEnv = process.env) {
  return [env.VERCEL_PROJECT_PRODUCTION_URL, env.VERCEL_BRANCH_URL, env.VERCEL_URL]
    .map((host) => host?.trim().toLowerCase())
    .filter((host): host is string => Boolean(host));
}
