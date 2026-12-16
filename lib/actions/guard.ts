import 'server-only';
import { effectivePlan, planLimits } from '@/lib/plans';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

export function ok<T>(data: T): ActionResult<T> {
  return { ok: true, data };
}
export function fail(error: string): ActionResult<never> {
  return { ok: false, error };
}

export async function currentUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new ActionError('You are signed out. Please sign in again.');
  return { supabase, user };
}

export class ActionError extends Error {}

/**
 * Confirms the signed-in user belongs to the workspace (optionally as owner/admin) and returns
 * an admin client plus the plan limits that apply to it (the owner's plan).
 */
export async function workspaceGuard(workspaceId: string, opts: { admin?: boolean } = {}) {
  const { supabase, user } = await currentUser();
  const { data: member } = await supabase
    .from('workspace_members')
    .select('role')
    .eq('workspace_id', workspaceId)
    .eq('user_id', user.id)
    .maybeSingle();
  if (!member) throw new ActionError('Workspace not found.');
  if (opts.admin && member.role === 'member') throw new ActionError('Only workspace admins can do that.');
  const db = createAdminClient();
  const { data: ws } = await db
    .from('workspaces')
    .select('*, owner:profiles!workspaces_owner_id_fkey(id, email, plan, plan_status, plan_ends_at)')
    .eq('id', workspaceId)
    .single();
  if (!ws) throw new ActionError('Workspace not found.');
  const owner = ws.owner as unknown as { id: string; email: string; plan: 'free' | 'pro' | 'agency'; plan_status: string; plan_ends_at: string | null };
  const plan = effectivePlan(owner);
  return { supabase, user, db, workspace: ws, role: member.role, owner, plan, limits: planLimits(plan) };
}

/** Wraps an action body so thrown ActionErrors become friendly results and others are logged. */
export async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return ok(await fn());
  } catch (err) {
    if (err instanceof ActionError) return fail(err.message);
    // Next.js redirect()/notFound() throw special errors that must propagate.
    if (err && typeof err === 'object' && 'digest' in err && String((err as { digest: unknown }).digest).startsWith('NEXT_')) throw err;
    console.error('[action]', err);
    return fail('Something went wrong. Please try again.');
  }
}
