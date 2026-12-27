import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';

function safeNext(next: string | null): string {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/app';
}

// OAuth and email links (PKCE) land here with ?code=...
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get('code');
  const next = safeNext(searchParams.get('next'));
  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(`${origin}${next}`);
    // The link was opened in a different browser or device from the one that asked for it, so
    // the PKCE verifier cookie is missing. Supabase has already verified the email by now, so a
    // sign-up is confirmed: send people to sign in rather than telling them the link is broken.
    if (error.code === 'pkce_code_verifier_not_found') {
      if (next === '/reset-password') return NextResponse.redirect(`${origin}/forgot-password?error=browser`);
      return NextResponse.redirect(`${origin}/login?confirmed=1${next !== '/app' ? `&next=${encodeURIComponent(next)}` : ''}`);
    }
  }
  return NextResponse.redirect(`${origin}/login?error=link`);
}
