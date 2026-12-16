import type { Metadata } from 'next';
import { PipelineBoard, type PipelineCard } from '@/components/pipeline/pipeline-board';
import { requireWorkspace } from '@/lib/auth';

export const metadata: Metadata = { title: 'Pipeline' };

export default async function PipelinePage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { supabase } = await requireWorkspace(workspaceId);
  const { data } = await supabase
    .from('signals')
    .select('id, platform, title, content, url, score, status, author_handle, community, posted_at, replied_at, updated_at, notes')
    .eq('workspace_id', workspaceId)
    .in('status', ['saved', 'replied', 'conversation', 'won', 'lost'])
    .order('updated_at', { ascending: false })
    .limit(500);
  return <PipelineBoard workspaceId={workspaceId} cards={(data ?? []) as PipelineCard[]} />;
}
