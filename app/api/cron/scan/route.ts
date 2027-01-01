import { NextResponse } from 'next/server';
import { runScan } from '@/lib/pipeline/scan';
import { automaticScans } from '@/lib/plans';
import { isAuthorizedCron } from '@/lib/server/cron-auth';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

// Called every 15 minutes (vercel.json, or Supabase pg_cron — see docs/DEPLOYMENT.md).
// Each call claims up to BATCH due workspaces; anything left over is picked up next time.
const BATCH = 6;
const TIME_BUDGET_MS = 240_000;

export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const db = createAdminClient();
  // Clear expired cached responses and old rate-limit counters.
  const { error: purgeError } = await db.rpc('purge_expired');
  if (purgeError) console.error('[cron] purge failed', purgeError.message);
  // Paused: claim nothing, so no workspace is scanned and no searches are spent.
  if (!automaticScans()) return NextResponse.json({ claimed: 0, results: [], paused: true });
  const started = Date.now();
  const { data: due, error } = await db.rpc('claim_due_workspaces', { p_limit: BATCH });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const results: { workspaceId: string; status: string; inserted?: number; error?: string }[] = [];
  for (const ws of due ?? []) {
    if (Date.now() - started > TIME_BUDGET_MS) {
      // Release the lock so the next run picks it up immediately.
      await db.from('workspaces').update({ scan_lock_until: null }).eq('id', ws.id);
      results.push({ workspaceId: ws.id, status: 'deferred' });
      continue;
    }
    try {
      const summary = await runScan(db, ws.id, { trigger: 'schedule' });
      results.push({ workspaceId: ws.id, status: summary.status, inserted: summary.inserted });
    } catch (err) {
      results.push({ workspaceId: ws.id, status: 'failed', error: (err as Error).message });
    }
  }
  return NextResponse.json({ claimed: due?.length ?? 0, results, ms: Date.now() - started });
}

export const POST = GET;
