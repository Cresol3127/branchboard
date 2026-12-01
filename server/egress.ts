import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

/**
 * Hosted mode must not let a user point the server at internal addresses (SSRF). Endpoints a
 * user can choose (custom, Ollama Cloud) must be HTTPS and resolve only to public addresses.
 * Requests also refuse redirects, so a public host cannot bounce the server inward.
 */
const blocked = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const)
  blocked.addSubnet(network, prefix, 'ipv4');
for (const [network, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b::', 96],
  ['100::', 64],
  ['2001:db8::', 32],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const)
  blocked.addSubnet(network, prefix, 'ipv6');

export function isPublicAddress(address: string) {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return isPublicAddress(mapped[1]);
  const family = isIP(address);
  if (!family) return false;
  return !blocked.check(address, family === 4 ? 'ipv4' : 'ipv6');
}

export type Resolver = (hostname: string) => Promise<string[]>;
const systemResolver: Resolver = async (hostname) =>
  (await lookup(hostname, { all: true, verbatim: true })).map((entry) => entry.address);

export async function assertPublicEndpoint(baseURL: string, resolve: Resolver = systemResolver) {
  const message = 'Use a public HTTPS endpoint. Private, local and internal addresses are blocked.';
  let url: URL;
  try {
    url = new URL(baseURL);
  } catch {
    throw new Error(message);
  }
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (url.protocol !== 'https:' || !host || host === 'localhost' || host.endsWith('.localhost'))
    throw new Error(message);
  const addresses = isIP(host) ? [host] : await resolve(host).catch(() => []);
  if (!addresses.length || !addresses.every(isPublicAddress)) throw new Error(message);
}
