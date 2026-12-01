import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

/** `anonymous`: a guest (Supabase anonymous sign-in) who can upgrade to a full account later. */
export type AuthUser = { id: string; email: string; anonymous: boolean };
export type VerifyToken = (token: string) => Promise<AuthUser>;

/**
 * Verify a Supabase access token locally against the project's JWKS (asymmetric signing keys).
 * `keys` is injectable so tests can sign tokens with a local keypair and never call Supabase.
 */
export function supabaseVerifier(supabaseUrl: string, keys?: JWTVerifyGetKey): VerifyToken {
  const issuer = `${supabaseUrl.replace(/\/+$/, '')}/auth/v1`;
  const jwks = keys ?? createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));
  return async (token) => {
    const { payload } = await jwtVerify(token, jwks, {
      issuer,
      audience: 'authenticated',
      algorithms: ['ES256', 'RS256'],
    });
    if (typeof payload.sub !== 'string' || !payload.sub || payload.role !== 'authenticated')
      throw new Error('Not a signed-in user.');
    return {
      id: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : '',
      anonymous: payload.is_anonymous === true,
    };
  };
}

/** The Bearer token from an Authorization header, or undefined. */
export function bearerToken(header: string | undefined) {
  const match = /^Bearer ([A-Za-z0-9._~+/=-]{20,8192})$/.exec(header ?? '');
  return match?.[1];
}
