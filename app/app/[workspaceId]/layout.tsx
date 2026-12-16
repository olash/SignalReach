import { AppShell } from '@/components/app/app-shell';
import { requireWorkspace } from '@/lib/auth';

export default async function WorkspaceLayout({ children, params }: { children: React.ReactNode; params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { supabase, workspace } = await requireWorkspace(workspaceId);
  const { count } = await supabase
    .from('signals')
    .select('id', { count: 'exact', head: true })
    .eq('workspace_id', workspaceId)
    .eq('status', 'new')
    .gte('score', workspace.min_score);
  return (
    <AppShell workspaceId={workspaceId} newCount={count ?? 0}>
      {children}
    </AppShell>
  );
}
