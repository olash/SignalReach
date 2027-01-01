import { NextResponse } from 'next/server';
import { env } from '@/lib/env';
import { buildDigestEmail, sendEmail, type AlertSignal } from '@/lib/notify';
import { isAuthorizedCron } from '@/lib/server/cron-auth';
import { checkProviderBalances, sendUsageSummary } from '@/lib/server/provider-health';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

// Daily: warn the operator about low provider balances, then email each workspace the new
// signals above its inbox threshold since the last digest.
export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!env.resendApiKey()) return NextResponse.json({ skipped: 'RESEND_API_KEY not set' });
  const db = createAdminClient();
  const balances = await checkProviderBalances(db).catch((err) => ({ error: (err as Error).message }));
  await sendUsageSummary(db).catch((err) => console.error('[digest] usage summary failed', (err as Error).message));
  const now = new Date();
  const { data: workspaces } = await db.from('workspaces').select('id, name, min_score, last_digest_at').eq('email_digest', true);
  let sent = 0;
  for (const ws of workspaces ?? []) {
    const since = ws.last_digest_at ?? new Date(now.getTime() - 24 * 3600 * 1000).toISOString();
    const { data: signals } = await db
      .from('signals')
      .select('id, platform, title, content, url, score, score_reason, author_handle')
      .eq('workspace_id', ws.id)
      .eq('status', 'new')
      .gte('created_at', since)
      .gte('score', ws.min_score)
      .order('score', { ascending: false })
      .limit(15);
    if (signals?.length) {
      const { data: members } = await db.from('workspace_members').select('profile:profiles(email)').eq('workspace_id', ws.id);
      const { subject, html } = buildDigestEmail(ws.name, signals as AlertSignal[], `${env.siteUrl()}/app/${ws.id}/inbox`);
      for (const m of members ?? []) {
        const email = (m.profile as unknown as { email: string } | null)?.email;
        if (!email) continue;
        try {
          if (await sendEmail(email, subject, html)) sent++;
        } catch (err) {
          console.error('[digest] send failed', ws.id, (err as Error).message);
        }
      }
    }
    await db.from('workspaces').update({ last_digest_at: now.toISOString() }).eq('id', ws.id);
  }
  return NextResponse.json({ balances, workspaces: workspaces?.length ?? 0, emailsSent: sent });
}

export const POST = GET;
