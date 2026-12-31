import type { Metadata } from 'next';
import { SettingsScreen } from '@/components/settings/settings-screen';
import { requireWorkspace } from '@/lib/auth';
import { automaticScans, describeInterval } from '@/lib/plans';

export const metadata: Metadata = { title: 'Settings' };

export default async function SettingsPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { supabase, user, workspace, role, ownerLimits } = await requireWorkspace(workspaceId);
  const isAdmin = role !== 'member';
  const [{ data: members }, { data: invites }] = await Promise.all([
    supabase.from('workspace_members').select('user_id, role, created_at, profile:profiles(full_name, email, avatar_url)').eq('workspace_id', workspaceId).order('created_at'),
    isAdmin
      ? supabase.from('workspace_invites').select('id, email, created_at').eq('workspace_id', workspaceId).is('accepted_at', null).order('created_at')
      : Promise.resolve({ data: [] as { id: string; email: string; created_at: string }[] }),
  ]);
  return (
    <SettingsScreen
      workspace={workspace}
      userId={user.id}
      isAdmin={isAdmin}
      isOwner={workspace.owner_id === user.id}
      limits={{
        alerts: ownerLimits.alerts,
        seats: ownerLimits.seats,
        planName: ownerLimits.name,
        scans: { mode: ownerLimits.automaticScans, interval: describeInterval(ownerLimits.scanIntervalMinutes), paused: !automaticScans() },
      }}
      members={(members ?? []).map((m) => {
        const p = m.profile as unknown as { full_name: string | null; email: string; avatar_url: string | null } | null;
        return { userId: m.user_id, role: m.role, name: p?.full_name ?? null, email: p?.email ?? '', avatar: p?.avatar_url ?? null };
      })}
      invites={invites ?? []}
    />
  );
}
