import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { secondStepPending } from '@/lib/mfa';
import { contentSecurityPolicy, newNonce, usesNonce } from '@/lib/security/headers';
import { canonicalRedirect } from '@/lib/site';

const PROTECTED = ['/app', '/onboarding'];
const AUTH_PAGES = ['/login', '/signup'];

/**
 * Refreshes the Supabase session cookie on every request, guards private routes and sets the
 * Content-Security-Policy (with a fresh nonce on pages that render per request).
 */
export async function proxy(request: NextRequest) {
  const canonical = canonicalRedirect(
    { host: request.headers.get('host'), pathname: request.nextUrl.pathname, search: request.nextUrl.search },
    { siteUrl: process.env.NEXT_PUBLIC_SITE_URL, vercelEnv: process.env.VERCEL_ENV },
  );
  if (canonical) return NextResponse.redirect(canonical, 308);

  const path = request.nextUrl.pathname;
  const nonce = usesNonce(path) ? newNonce() : undefined;
  const csp = contentSecurityPolicy({
    nonce,
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
    dev: process.env.NODE_ENV === 'development',
    preview: process.env.VERCEL_ENV === 'preview',
    https: request.nextUrl.protocol === 'https:',
  });

  const cookies: { name: string; value: string; options: CookieOptions }[] = [];
  const extraHeaders: Record<string, string> = {};
  const finish = (response: NextResponse) => {
    for (const { name, value, options } of cookies) response.cookies.set(name, value, options);
    for (const [k, v] of Object.entries(extraHeaders)) response.headers.set(k, v);
    response.headers.set('Content-Security-Policy', csp);
    return response;
  };
  const next = () => {
    // Next.js reads the nonce from the request's policy and adds it to its own scripts.
    const headers = new Headers(request.headers);
    headers.set('Content-Security-Policy', csp);
    if (nonce) headers.set('x-nonce', nonce);
    return finish(NextResponse.next({ request: { headers } }));
  };

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return next();

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        cookies.push(...cookiesToSet);
        // Responses that refresh a session must never be cached and served to someone else.
        Object.assign(extraHeaders, headers ?? {});
      },
    },
  });

  // Do not put code between createServerClient and getUser(): it refreshes the session.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const isProtected = PROTECTED.some((p) => path === p || path.startsWith(p + '/'));
  if (!user && (isProtected || path === '/verify')) {
    const login = request.nextUrl.clone();
    login.pathname = '/login';
    login.search = `?next=${encodeURIComponent(path + request.nextUrl.search)}`;
    return finish(NextResponse.redirect(login));
  }
  // Signed in with the password but not yet the authenticator code: finish that first.
  const pending = user ? await secondStepPending(supabase, user) : false;
  if (pending && (isProtected || AUTH_PAGES.includes(path))) {
    const verify = request.nextUrl.clone();
    verify.pathname = '/verify';
    verify.search = `?next=${encodeURIComponent(isProtected ? path + request.nextUrl.search : '/app')}`;
    return finish(NextResponse.redirect(verify));
  }
  if (user && !pending && path === '/verify') {
    const app = request.nextUrl.clone();
    app.pathname = '/app';
    app.search = '';
    return finish(NextResponse.redirect(app));
  }
  if (user && AUTH_PAGES.includes(path)) {
    const app = request.nextUrl.clone();
    // Signed-in people who pick a paid plan on the pricing page go straight to Billing.
    const plan = request.nextUrl.searchParams.get('plan');
    app.pathname = plan === 'pro' || plan === 'agency' ? '/app/billing' : '/app';
    app.search = plan === 'pro' || plan === 'agency' ? `?plan=${plan}` : '';
    return finish(NextResponse.redirect(app));
  }
  return next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|api/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff2?)$).*)'],
};
