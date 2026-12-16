import { getAccount } from '@/lib/auth';
import { getUsage } from '@/lib/usage';
import { Sidebar } from './sidebar';

/** Server wrapper: loads account + usage and renders the sidebar around the page. */
export async function AppShell({ workspaceId, newCount, children }: { workspaceId?: string; newCount?: number; children: React.ReactNode }) {
  const { supabase, user, profile, plan, limits, workspaces } = await getAccount();
  const usage = await getUsage(supabase, user.id);
  const current = workspaces.find((w) => w.id === workspaceId) ?? workspaces[0] ?? null;
  return (
    <div className="flex min-h-screen bg-canvas">
      <Sidebar
        user={{ name: profile.full_name, email: profile.email, avatar: profile.avatar_url }}
        plan={plan}
        limits={{ drafts: limits.draftsPerMonth, workspaces: limits.workspaces, name: limits.name }}
        usage={usage}
        workspaces={workspaces.map((w) => ({ id: w.id, name: w.name, persona: w.persona, role: w.role, isOwner: w.owner_id === user.id }))}
        currentId={current?.id ?? null}
        inWorkspace={!!workspaceId}
        newCount={newCount ?? 0}
      />
      <div className="flex min-w-0 flex-1 flex-col pt-12 lg:pt-0">{children}</div>
    </div>
  );
}
