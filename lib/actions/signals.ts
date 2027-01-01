'use server';
import { revalidatePath } from 'next/cache';
import { draftReply, TONES, type Tone } from '@/lib/ai';
import { rateLimit } from '@/lib/server/rate-limit';
import { createAdminClient } from '@/lib/supabase/admin';
import type { Database } from '@/lib/supabase/database.types';
import { ActionError, currentUser, run, workspaceGuard } from './guard';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The signals among `ids` the signed-in user can see (RLS: members of their workspaces). */
async function visibleSignals(ids: string[]) {
  if (ids.some((id) => !UUID.test(id))) throw new ActionError('Signal not found.');
  const { supabase } = await currentUser();
  const { data, error } = await supabase.from('signals').select('id, workspace_id').in('id', ids);
  if (error) throw error;
  if (!data?.length) throw new ActionError('Signal not found.');
  return data;
}

type Status = Database['public']['Enums']['signal_status'];
const STATUSES: Status[] = ['new', 'saved', 'replied', 'conversation', 'won', 'lost', 'archived'];

export async function setSignalStatus(signalIds: string[], status: Status) {
  return run(async () => {
    if (!STATUSES.includes(status)) throw new ActionError('Unknown status.');
    if (signalIds.length === 0 || signalIds.length > 200) throw new ActionError('Select between 1 and 200 signals.');
    // Read through the user's session (RLS decides what they may touch), then write only those rows.
    const visible = await visibleSignals([...new Set(signalIds)]);
    const patch: Database['public']['Tables']['signals']['Update'] = { status };
    if (status === 'replied') patch.replied_at = new Date().toISOString();
    const { data, error } = await createAdminClient()
      .from('signals')
      .update(patch)
      .in('id', visible.map((v) => v.id))
      .select('id, workspace_id');
    if (error) throw error;
    if (!data?.length) throw new ActionError('Signal not found.');
    for (const ws of new Set(data.map((d) => d.workspace_id))) revalidatePath(`/app/${ws}`, 'layout');
    return { updated: data.length };
  });
}

export async function saveSignalNotes(signalId: string, notes: string) {
  return run(async () => {
    const [signal] = await visibleSignals([signalId]);
    const { error } = await createAdminClient().from('signals').update({ notes: String(notes).slice(0, 5000) }).eq('id', signal.id);
    if (error) throw error;
    return null;
  });
}

export async function generateDraft(input: { signalId: string; tone: Tone; instructions?: string; previousDraft?: string | null; variant?: number }) {
  return run(async () => {
    if (!TONES.includes(input.tone)) throw new ActionError('Unknown tone.');
    const { supabase } = await currentUser();
    const { data: signal } = await supabase
      .from('signals')
      .select('id, workspace_id, platform, title, content, author_name, author_handle, community')
      .eq('id', input.signalId)
      .maybeSingle();
    if (!signal) throw new ActionError('Signal not found.');
    const { db, user, workspace, limits } = await workspaceGuard(signal.workspace_id);
    await rateLimit('draftBurst', user.id);
    await rateLimit('draftHour', user.id);
    const { data: allowed } = await db.rpc('consume_usage', { p_user: workspace.owner_id, p_kind: 'drafts', p_limit: limits.draftsPerMonth });
    if (!allowed) throw new ActionError(`You've used all ${limits.draftsPerMonth} AI drafts on this plan this month. Upgrade for more.`);
    let content: string;
    try {
      content = await draftReply({
        offer: {
          persona: workspace.persona,
          productName: workspace.product_name,
          offerSummary: workspace.offer_summary,
          idealCustomer: workspace.ideal_customer,
          serviceArea: workspace.service_area,
          notOffered: workspace.not_offered,
          painPoints: workspace.pain_points,
          competitors: workspace.competitors,
        },
        platform: signal.platform,
        tone: input.tone,
        post: { title: signal.title, content: signal.content, authorName: signal.author_name ?? signal.author_handle, community: signal.community },
        instructions: input.instructions,
        signature: workspace.reply_signature,
        previousDraft: input.previousDraft,
        variant: input.variant,
      });
    } catch (err) {
      console.error('[draft] AI call failed', err);
      throw new ActionError('The AI writer is unavailable right now. Please try again in a minute.');
    }
    const { data: draft, error } = await db
      .from('drafts')
      .insert({ signal_id: signal.id, workspace_id: signal.workspace_id, content, tone: input.tone, instructions: input.instructions?.slice(0, 500) || null, created_by: user.id })
      .select('id, content, tone, instructions, created_at')
      .single();
    if (error) throw error;
    revalidatePath(`/app/${signal.workspace_id}`, 'layout');
    return draft;
  });
}
