import 'server-only';
import { after } from 'next/server';
import { runScan } from '@/lib/pipeline/scan';
import type { AdminClient } from '@/lib/supabase/admin';

/** Creates a queued scan run and processes it after the response is sent. */
export async function queueScan(db: AdminClient, workspaceId: string, trigger: 'manual' | 'onboarding', userId: string) {
  const { data: runRow, error } = await db
    .from('scan_runs')
    .insert({ workspace_id: workspaceId, trigger, status: 'queued', created_by: userId })
    .select('id')
    .single();
  if (error || !runRow) throw new Error(`Could not queue scan: ${error?.message}`);
  await db.from('workspaces').update({ scan_lock_until: new Date(Date.now() + 10 * 60_000).toISOString() }).eq('id', workspaceId);
  after(async () => {
    try {
      await runScan(db, workspaceId, { trigger, scanRunId: runRow.id, createdBy: userId });
    } catch (err) {
      console.error('[scan] background scan failed', err);
    }
  });
  return runRow.id;
}
