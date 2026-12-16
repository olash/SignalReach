'use client';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { startScan } from '@/lib/actions/scan';
import { createClient } from '@/lib/supabase/client';
import type { ScanRunInfo } from './types';

const ACTIVE = new Set(['queued', 'running']);

/** Starts scans and polls the latest run until it finishes, then refreshes server data. */
export function useScan(workspaceId: string, latestRun: ScanRunInfo | null) {
  const router = useRouter();
  const [run, setRun] = useState<ScanRunInfo | null>(latestRun);
  const [starting, setStarting] = useState(false);
  const watching = useRef<string | null>(latestRun && ACTIVE.has(latestRun.status) ? latestRun.id : null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const id = watching.current;
    if (!id) return;
    const supabase = createClient();
    let stopped = false;
    const timer = setInterval(async () => {
      const { data } = await supabase.from('scan_runs').select('id, status, inserted, created_at, finished_at').eq('id', id).maybeSingle();
      if (stopped || !data) return;
      setRun(data as ScanRunInfo);
      if (!ACTIVE.has(data.status)) {
        clearInterval(timer);
        watching.current = null;
        if (data.status === 'failed') toast.error('The scan failed. We will retry on the next schedule.');
        else toast.success(data.inserted ? `Found ${data.inserted} new signal${data.inserted === 1 ? '' : 's'}` : 'Scan finished. Nothing new this time.');
        router.refresh();
      }
    }, 2500);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [tick, router]);

  const scan = useCallback(async () => {
    setStarting(true);
    const res = await startScan(workspaceId);
    setStarting(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    watching.current = res.data.scanRunId;
    setRun({ id: res.data.scanRunId, status: 'queued', inserted: 0, created_at: new Date().toISOString(), finished_at: null });
    setTick((t) => t + 1);
    if (res.data.alreadyRunning) toast('A scan is already running.');
  }, [workspaceId]);

  return { run, scanning: starting || (!!run && ACTIVE.has(run.status)), scan };
}
