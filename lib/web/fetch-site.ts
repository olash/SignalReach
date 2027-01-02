import { lookup as dnsLookup, type LookupAddress, type LookupOptions } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';
import { env } from '@/lib/env';

// Fetches a user-supplied website so the AI can build an offer profile. Because the URL comes
// from a user, it must not reach internal infrastructure (SSRF). Every address is checked when
// the connection is made, not beforehand, so a DNS answer that changes between a check and the
// request (DNS rebinding) can't slip through; each redirect hop is checked the same way.

const BLOCKED = new BlockList();
// Reserved, private, loopback, link-local, shared, documentation, benchmark and multicast ranges.
for (const [net, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) BLOCKED.addSubnet(net, prefix, 'ipv4');
for (const [net, prefix] of [
  ['::', 128], ['::1', 128], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64], ['2001::', 32],
  ['2001:db8::', 32], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8],
] as const) BLOCKED.addSubnet(net, prefix, 'ipv6');

/** True for any address that isn't a normal public one (IPv4-mapped IPv6 included). */
export function isPrivateIp(ip: string): boolean {
  const family = isIP(ip);
  if (family === 0) return true;
  if (family === 6) {
    const mapped = ip.toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
    return BLOCKED.check(ip, 'ipv6');
  }
  return BLOCKED.check(ip, 'ipv4');
}

export class BlockedAddressError extends Error {
  constructor() {
    super('That address is not publicly reachable');
    this.name = 'BlockedAddressError';
  }
}

export function normalizeUrl(input: string): URL {
  const trimmed = input.trim();
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed);
  if (hasScheme && !/^https?:\/\//i.test(trimmed)) throw new Error('Only http(s) URLs are allowed');
  const url = new URL(hasScheme ? trimmed : `https://${trimmed}`);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Only http(s) URLs are allowed');
  if (url.username || url.password) throw new Error('URLs with credentials are not allowed');
  // Websites are on the standard ports; anything else is more likely an internal service.
  if (url.port && url.port !== '80' && url.port !== '443') throw new Error('Only standard web ports are allowed');
  return url;
}

function isInternalName(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/\.$/, '');
  return h === 'localhost' || /\.(local|localhost|internal|lan|home|corp|intranet)$/.test(h) || !h.includes('.');
}

/** Checks a host before a request (used for early, friendly errors; the connection checks again). */
export async function assertPublicHost(hostname: string): Promise<void> {
  const bare = hostname.replace(/^\[|\]$/g, '');
  if (isIP(bare)) {
    if (isPrivateIp(bare)) throw new BlockedAddressError();
    return;
  }
  if (isInternalName(bare)) throw new BlockedAddressError();
  const addresses = await new Promise<LookupAddress[]>((resolve, reject) =>
    dnsLookup(bare, { all: true }, (err, list) => (err ? reject(err) : resolve(list))),
  );
  if (addresses.length === 0 || addresses.some((a) => isPrivateIp(a.address))) throw new BlockedAddressError();
}

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;
/** Resolves a name to all its addresses (dns.lookup with all: true). Replaceable in tests. */
export type Resolver = (hostname: string, callback: (err: NodeJS.ErrnoException | null, list: LookupAddress[]) => void) => void;
const systemResolver: Resolver = (hostname, cb) => dnsLookup(hostname, { all: true }, cb);

/**
 * A dns.lookup for the connection itself that refuses private addresses, so the address that is
 * checked is the address that is connected to.
 */
export function guardedLookup(resolve: Resolver = systemResolver) {
  return (hostname: string, options: LookupOptions, callback: LookupCallback) => {
    resolve(hostname, (err, list) => {
      if (err) return callback(err, []);
      if (list.length === 0 || list.some((a) => isPrivateIp(a.address))) return callback(new BlockedAddressError() as NodeJS.ErrnoException, []);
      if (options.all) callback(null, list);
      else callback(null, list[0].address, list[0].family);
    });
  };
}

export function extractText(html: string): string {
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '';
  const meta =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i)?.[1] ??
    html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']*)["']/i)?.[1] ??
    '';
  const body = html
    .replace(/<(script|style|noscript|svg|iframe)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(br|\/p|\/h\d|\/li|\/div)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
  return [title.trim(), meta.trim(), body].filter(Boolean).join('\n').slice(0, 12_000);
}

/** The most of a page that is read. Pages are cut off here, not rejected. */
export const MAX_PAGE_BYTES = 1_500_000;
const TEXT_TYPES = /^(text\/html|application\/xhtml\+xml|text\/plain)\b/i;

interface PageResponse {
  status: number;
  location: string | null;
  body: string;
}

/** One GET, without following redirects. `resolve` is replaceable for tests only. */
export function getPage(url: URL, opts: { resolve?: Resolver; timeoutMs?: number } = {}): Promise<PageResponse> {
  const mod = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = mod.request(
      url,
      {
        method: 'GET',
        lookup: guardedLookup(opts.resolve) as never,
        timeout: opts.timeoutMs ?? 10_000,
        headers: { 'user-agent': `SignalReachBot/1.0 (+${env.siteUrl()})`, accept: 'text/html,application/xhtml+xml', 'accept-encoding': 'identity' },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.resume();
          return resolve({ status, location: res.headers.location ?? null, body: '' });
        }
        const type = String(res.headers['content-type'] ?? '');
        if (status >= 200 && status < 300 && type && !TEXT_TYPES.test(type)) {
          res.destroy();
          return reject(new Error("That link isn't a web page"));
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (chunk: Buffer) => {
          const room = MAX_PAGE_BYTES - size;
          if (room <= 0) return;
          chunks.push(chunk.length > room ? chunk.subarray(0, room) : chunk);
          size += Math.min(chunk.length, room);
          if (size >= MAX_PAGE_BYTES) {
            res.destroy();
            resolve({ status, location: null, body: new TextDecoder().decode(Buffer.concat(chunks)) });
          }
        });
        res.on('end', () => resolve({ status, location: null, body: new TextDecoder().decode(Buffer.concat(chunks)) }));
        res.on('error', reject);
      },
    );
    // `timeout` is per idle socket; this caps the whole request, so a slow-drip server can't hold it.
    const deadline = setTimeout(() => req.destroy(new Error('The site took too long to respond')), (opts.timeoutMs ?? 10_000) + 5_000);
    req.on('timeout', () => req.destroy(new Error('The site took too long to respond')));
    req.on('error', reject);
    req.on('close', () => clearTimeout(deadline));
    req.end();
  });
}

/** Messages that are safe and useful to show; anything else (socket or TLS details) is summarised. */
const SHOWN = /^(That address|That link|The site|Too many|Only |URLs with|Invalid URL)/;

export async function fetchSiteText(input: string, opts: { resolve?: Resolver } = {}): Promise<{ url: string; text: string }> {
  try {
    return await readSite(input, opts);
  } catch (err) {
    const message = (err as Error)?.message ?? '';
    if (err instanceof BlockedAddressError || SHOWN.test(message)) throw err;
    if (/ENOTFOUND|EAI_AGAIN/.test(message)) throw new Error('The site could not be found');
    throw new Error('The site could not be reached');
  }
}

async function readSite(input: string, opts: { resolve?: Resolver }): Promise<{ url: string; text: string }> {
  let url = normalizeUrl(input);
  for (let hop = 0; hop < 4; hop++) {
    // Literal IPs skip DNS, so they are checked here; names are checked when connecting.
    const bare = url.hostname.replace(/^\[|\]$/g, '');
    if ((isIP(bare) && isPrivateIp(bare)) || (!isIP(bare) && isInternalName(bare))) throw new BlockedAddressError();
    const res = await getPage(url, opts);
    if (res.status >= 300 && res.status < 400 && res.location) {
      url = normalizeUrl(new URL(res.location, url).toString());
      continue;
    }
    if (res.status < 200 || res.status >= 300) throw new Error(`The site responded with ${res.status}`);
    return { url: url.toString(), text: extractText(res.body) };
  }
  throw new Error('Too many redirects');
}
