'use server';
import { revalidatePath } from 'next/cache';
import { scansAutomatically } from '@/lib/plans';
import { queueScan } from '@/lib/server/queue-scan';
import { rateLimit } from '@/lib/server/rate-limit';
import { ActionError, run, workspaceGuard } from './guard';

export async function startScan(workspaceId: string) {
  return run(async () => {
    const { db, user, limits, workspace } = await workspaceGuard(workspaceId);
    const { data: active } = await db
      .from('scan_runs')
      .select('id')
      .eq('workspace_id', workspaceId)
      .in('status', ['queued', 'running'])
      .gte('created_at', new Date(Date.now() - 10 * 60_000).toISOString())
      .limit(1);
    if (active?.length) return { scanRunId: active[0].id, alreadyRunning: true };
    const { count } = await db.from('keywords').select('id', { count: 'exact', head: true }).eq('workspace_id', workspaceId).eq('kind', 'include');
    if (!count) throw new ActionError('Add at least one keyword before scanning.');
    await rateLimit('scan', workspaceId);
    const { data: allowed } = await db.rpc('consume_usage', { p_user: user.id, p_kind: 'manual_scans', p_limit: limits.manualScansPerMonth });
    if (!allowed)
      throw new ActionError(`You've used all ${limits.manualScansPerMonth} scans this month. ${scansAutomatically(limits, workspace.auto_scan) ? 'Automatic scans keep running.' : 'They reset on the 1st.'}`);
    const scanRunId = await queueScan(db, workspaceId, 'manual', user.id);
    revalidatePath(`/app/${workspaceId}`, 'layout');
    return { scanRunId, alreadyRunning: false };
  });
}
