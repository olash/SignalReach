import { SourceError } from './types';

export interface FetchJsonOptions extends RequestInit {
  provider: string;
  timeoutMs?: number;
  retries?: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * fetch + JSON with a timeout and retries on 429/5xx. Throws SourceError with the provider
 * name so scan logs say which source failed.
 */
export async function fetchJson<T = unknown>(url: string, opts: FetchJsonOptions): Promise<T> {
  const { provider, timeoutMs = 20_000, retries = 2, signal, ...init } = opts;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const timeout = AbortSignal.timeout(timeoutMs);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    try {
      const res = await fetch(url, { ...init, signal: combined });
      if (res.status === 429 || res.status >= 500) {
        lastErr = new SourceError(`${provider} responded ${res.status}`, provider, res.status);
        if (attempt < retries) {
          const retryAfter = Number(res.headers.get('retry-after'));
          await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 10) * 1000 : 500 * 2 ** attempt);
          continue;
        }
        throw lastErr;
      }
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new SourceError(`${provider} responded ${res.status}: ${body.slice(0, 200)}`, provider, res.status);
      }
      return (await res.json()) as T;
    } catch (err) {
      if (err instanceof SourceError && err.status && err.status < 500 && err.status !== 429) throw err;
      lastErr = err;
      if (signal?.aborted) break;
      if (attempt < retries) await sleep(500 * 2 ** attempt);
    }
  }
  if (lastErr instanceof SourceError) throw lastErr;
  throw new SourceError(`${provider} request failed: ${(lastErr as Error)?.message ?? 'unknown error'}`, provider);
}

/** Strip HTML tags and decode the handful of entities these APIs return. */
export function htmlToText(html: string | null | undefined): string {
  if (!html) return '';
  return html
    .replace(/<p>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#x2F;/g, '/')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function toIso(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') {
    // Seconds vs milliseconds.
    const ms = value < 1e12 ? value * 1000 : value;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const d = new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function num(value: unknown): number | undefined {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : undefined;
}

export function str(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  return s === '' ? null : s;
}
