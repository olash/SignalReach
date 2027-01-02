// Security headers. Every page renders per request, so each gets a strict policy: only scripts
// carrying this request's nonce, and what they load, may run. The one static page (the 404 page,
// served for unknown paths) can't carry a nonce, so its scripts are limited to this site; it
// shows no user content.

/** Paths whose pages render per request and so can carry a nonce. */
const NONCE_PATHS = ['/app', '/onboarding', '/login', '/signup', '/forgot-password', '/reset-password', '/verify', '/pricing', '/privacy', '/terms', '/refunds'];

export function usesNonce(path: string): boolean {
  return path === '/' || NONCE_PATHS.some((p) => path === p || path.startsWith(p + '/'));
}

export function newNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

const TURNSTILE = 'https://challenges.cloudflare.com';

export function contentSecurityPolicy(opts: { nonce?: string; supabaseUrl?: string; dev?: boolean; preview?: boolean; https?: boolean }): string {
  const { nonce, dev = false, preview = false, https = true } = opts;
  let supabase = '';
  try {
    if (opts.supabaseUrl) supabase = new URL(opts.supabaseUrl).origin;
  } catch {
    supabase = '';
  }
  // Vercel's comment toolbar on preview deployments.
  const toolbar = preview ? ['https://vercel.live', 'https://*.vercel.live'] : [];
  const script = nonce
    ? ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", TURNSTILE, ...toolbar]
    : ["'self'", "'unsafe-inline'", ...toolbar];
  if (dev) script.push("'unsafe-eval'");
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': script,
    // React and Radix set style attributes, and the toaster adds a style tag: styles can't use a nonce.
    'style-src': ["'self'", "'unsafe-inline'"],
    // Avatars come from each platform's image hosts.
    'img-src': ["'self'", 'data:', 'blob:', 'https:'],
    'font-src': ["'self'", 'data:', ...(preview ? ['https://vercel.live'] : [])],
    'connect-src': ["'self'", ...(supabase ? [supabase] : []), TURNSTILE, ...(preview ? ['https://vercel.live', 'wss://ws-us3.pusher.com'] : []), ...(dev ? ['ws:'] : [])],
    'frame-src': [TURNSTILE, ...(preview ? ['https://vercel.live'] : [])],
    'worker-src': ["'self'", 'blob:'],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
    'manifest-src': ["'self'"],
  };
  const parts = Object.entries(directives).map(([k, v]) => `${k} ${v.join(' ')}`);
  if (https && !dev) parts.push('upgrade-insecure-requests');
  return parts.join('; ');
}

/** Headers for every response (pages, API routes and files). Set in next.config.ts. */
export const STATIC_SECURITY_HEADERS = [
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'X-DNS-Prefetch-Control', value: 'on' },
];

/** API routes return JSON, never a page: nothing may run or be framed. */
export const API_CSP = "default-src 'none'; frame-ancestors 'none'";
