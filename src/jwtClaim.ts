/** Read one JWT claim without verifying it. The server and database verify; this only decides. */
export function tokenClaim(token: string | undefined, claim: string): unknown {
  try {
    const part = token?.split('.')[1];
    if (!part) return undefined;
    const padded = part.replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(padded.padEnd(Math.ceil(padded.length / 4) * 4, '=')))[claim];
  } catch {
    return undefined;
  }
}
