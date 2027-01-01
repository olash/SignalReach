'use client';
import { useEffect, useEffectEvent, useRef } from 'react';

// Cloudflare Turnstile: a CAPTCHA that usually needs no clicks. Shown only when
// NEXT_PUBLIC_TURNSTILE_SITE_KEY is set; Supabase Auth checks the token (turn on CAPTCHA
// protection in Supabase with the widget's secret key, after this key is live).

export const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || undefined;

interface TurnstileApi {
  render(el: HTMLElement, opts: Record<string, unknown>): string;
  remove(id: string): void;
}
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let loading: Promise<void> | null = null;
function loadScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  // Added by the app's own (nonce-trusted) script, so the Content-Security-Policy allows it.
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      loading = null;
      reject(new Error('The security check could not load.'));
    };
    document.head.appendChild(s);
  });
  return loading;
}

/**
 * Renders the check and reports a token (or null once it expires or fails). Tokens work once:
 * change `resetKey` after each attempt to get a fresh one.
 */
export function Turnstile({ onToken, resetKey = 0, action }: { onToken: (token: string | null) => void; resetKey?: number; action: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const report = useEffectEvent((token: string | null) => onToken(token));

  useEffect(() => {
    if (!TURNSTILE_SITE_KEY || !ref.current) return;
    let id: string | undefined;
    let cancelled = false;
    report(null);
    loadScript()
      .then(() => {
        if (cancelled || !ref.current || !window.turnstile) return;
        id = window.turnstile.render(ref.current, {
          sitekey: TURNSTILE_SITE_KEY,
          action,
          appearance: 'interaction-only',
          callback: (token: string) => report(token),
          'expired-callback': () => report(null),
          'error-callback': () => report(null),
        });
      })
      .catch(() => report(null));
    return () => {
      cancelled = true;
      if (id && window.turnstile) window.turnstile.remove(id);
    };
  }, [resetKey, action]);

  if (!TURNSTILE_SITE_KEY) return null;
  return <div ref={ref} className="flex justify-center empty:hidden" />;
}

/** Whether a form may submit: always without Turnstile, otherwise once a token has arrived. */
export function captchaReady(token: string | null): boolean {
  return !TURNSTILE_SITE_KEY || !!token;
}
