import 'server-only';
import { cache } from 'react';
import { notFound, redirect } from 'next/navigation';
import { effectivePlan, planLimits, type PlanTier } from '@/lib/plans';
import { createClient } from '@/lib/supabase/server';
import type { Database } from '@/lib/supabase/database.types';

export type Workspace = Database['public']['Tables']['workspaces']['Row'];
export type Profile = Database['public']['Tables']['profiles']['Row'];
export type MemberRole = Database['public']['Enums']['member_role'];

export const getSession = cache(async () => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user };
});

export async function requireUser() {
  const { supabase, user } = await getSession();
  if (!user) redirect('/login');
  return { supabase, user };
}

export const getAccount = cache(async () => {
  const { supabase, user } = await requireUser();
  const [{ data: profile }, { data: memberships }] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', user.id).single(),
    supabase
      .from('workspace_members')
      .select('role, workspace:workspaces(*)')
      .eq('user_id', user.id)
      .order('created_at', { ascending: true }),
  ]);
  if (!profile) redirect('/login');
  const plan: PlanTier = effectivePlan(profile);
  const workspaces = (memberships ?? [])
    .map((m) => ({ ...(m.workspace as unknown as Workspace), role: m.role as MemberRole }))
    .filter((w) => w.id);
  return { supabase, user, profile, plan, limits: planLimits(plan), workspaces };
});

/** Loads a workspace the current user belongs to, or 404s. RLS makes non-members invisible. */
export const requireWorkspace = cache(async (workspaceId: string) => {
  const account = await getAccount();
  const ws = account.workspaces.find((w) => w.id === workspaceId);
  if (!ws) notFound();
  // Plan limits follow the workspace owner (so agency clients get agency limits).
  let ownerPlan = account.plan;
  if (ws.owner_id !== account.user.id) {
    const { data: owner } = await account.supabase.from('profiles').select('plan, plan_status, plan_ends_at').eq('id', ws.owner_id).maybeSingle();
    if (owner) ownerPlan = effectivePlan(owner);
  }
  return { ...account, workspace: ws, role: ws.role, ownerPlan, ownerLimits: planLimits(ownerPlan) };
});
