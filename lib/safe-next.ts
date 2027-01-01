const BASE = 'https://signalreach.invalid';
const UNSAFE = /[\\\u0000-\u001f\u007f]/;

/**
 * Where to go after signing in: a path on this site, or `fallback`. Stops open redirects such
 * as "//evil.com", "/\evil.com" (browsers read "\" as "/"), their percent-encoded forms, and
 * control characters.
 */
export function safeNext(next: string | null | undefined, fallback = '/app'): string {
  if (!next || next.length > 2048 || !next.startsWith('/') || next.startsWith('//') || UNSAFE.test(next)) return fallback;
  let decoded: string;
  try {
    decoded = decodeURIComponent(next);
  } catch {
    return fallback;
  }
  if (decoded.startsWith('//') || UNSAFE.test(decoded)) return fallback;
  try {
    const url = new URL(next, BASE);
    if (url.origin !== BASE) return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
