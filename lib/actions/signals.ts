'use server';
import { revalidatePath } from 'next/cache';
import { draftReply, TONES, type Tone } from '@/lib/ai';
import type { Database } from '@/lib/supabase/database.types';
import { ActionError, currentUser, run, workspaceGuard } from './guard';

type Status = Database['public']['Enums']['signal_status'];
const STATUSES: Status[] = ['new', 'saved', 'replied', 'conversation', 'won', 'lost', 'archived'];

export async function setSignalStatus(signalIds: string[], status: Status) {
  return run(async () => {
    if (!STATUSES.includes(status)) throw new ActionError('Unknown status.');
    if (signalIds.length === 0 || signalIds.length > 200) throw new ActionError('Select between 1 and 200 signals.');
    const { supabase } = await currentUser();
    // RLS only lets members update their own workspaces' signals.
    const patch: Database['public']['Tables']['signals']['Update'] = { status };
    if (status === 'replied') patch.replied_at = new Date().toISOString();
    const { data, error } = await supabase.from('signals').update(patch).in('id', signalIds).select('id, workspace_id');
    if (error) throw error;
    if (!data?.length) throw new ActionError('Signal not found.');
    revalidatePath(`/app/${data[0].workspace_id}`, 'layout');
    return { updated: data.length };
  });
}

export async function saveSignalNotes(signalId: string, notes: string) {
  return run(async () => {
    const { supabase } = await currentUser();
    const { error } = await supabase.from('signals').update({ notes: notes.slice(0, 5000) }).eq('id', signalId);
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
