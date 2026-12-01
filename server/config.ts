import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { providerIds } from '../src/providers.js';
import type { AppOptions } from './app.js';
import { hostedEnv, supabaseServices, vercelHosts } from './hosted.js';

/** BRANCHBOARD_MODE=hosted turns on accounts; anything else (or unset) is the local app. */
export function serverMode(env: NodeJS.ProcessEnv = process.env) {
  const mode = (env.BRANCHBOARD_MODE || 'local').trim().toLowerCase();
  if (mode !== 'local' && mode !== 'hosted')
    throw new Error('BRANCHBOARD_MODE must be "local" or "hosted".');
  return mode;
}

/** App options from the environment. Hosted mode refuses to start with incomplete settings. */
export function appOptions(env: NodeJS.ProcessEnv = process.env): AppOptions {
  const allowedHosts = (env.BRANCHBOARD_ALLOWED_HOSTS || '').split(',');
  if (serverMode(env) === 'hosted')
    return {
      allowedHosts: [...allowedHosts, ...vercelHosts(env)],
      hosted: supabaseServices(hostedEnv(env)),
    };
  return {
    allowedHosts,
    apiKey: env.OPENAI_API_KEY,
    model: env.OPENAI_MODEL,
    baseURL: env.OPENAI_BASE_URL,
    configPath: path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '../branchboard.providers.json',
    ),
    providers: Object.fromEntries(
      providerIds.map((id) => {
        const prefix = id.toUpperCase();
        return [
          id,
          {
            apiKey: env[`${prefix}_API_KEY`],
            baseURL: env[`${prefix}_BASE_URL`],
            model: env[`${prefix}_MODEL`],
          },
        ];
      }),
    ),
  };
}
