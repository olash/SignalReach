'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { extractOfferProfile, suggestKeywords, TONES } from '@/lib/ai';
import { env } from '@/lib/env';
import { sendWebhookAlert, WEBHOOK_URL } from '@/lib/notify';
import { effectivePlan, planLimits } from '@/lib/plans';
import { PLATFORMS } from '@/lib/platforms';
import { createAdminClient } from '@/lib/supabase/admin';
import type { Database } from '@/lib/supabase/database.types';
import { fetchSiteText } from '@/lib/web/fetch-site';
import { ActionError, currentUser, run, workspaceGuard } from './guard';
import { queueScan } from '@/lib/server/queue-scan';
import { rateLimit } from '@/lib/server/rate-limit';

const persona = z.enum(['freelancer', 'agency', 'saas']);
const term = z.string().trim().min(2).max(100);
const shortList = (max: number, len = 200) => z.array(z.string().trim().min(1).max(len)).max(max);

// ─── Onboarding helpers ─────────────────────────────────────────────────────

export async function analyzeWebsite(input: { url: string; persona: 'freelancer' | 'agency' | 'saas' }) {
  return run(async () => {
    const { user } = await currentUser();
    const p = persona.parse(input.persona);
    await rateLimit('analyze', user.id);
    let site: { url: string; text: string };
    try {
      site = await fetchSiteText(input.url);
    } catch (err) {
      throw new ActionError(`We couldn't read that website (${(err as Error).message}). You can describe your offer manually instead.`);
    }
    if (site.text.length < 40) throw new ActionError("That page doesn't have much text to read. Describe your offer manually instead.");
    try {
      return { url: site.url, ...(await extractOfferProfile(p, site.text, site.url)) };
    } catch (err) {
      console.error('[onboarding] offer extraction failed', err);
      throw new ActionError('The AI could not analyse the site right now. Describe your offer manually instead.');
    }
  });
}

export async function suggestKeywordsFor(input: {
  persona: 'freelancer' | 'agency' | 'saas';
  productName?: string | null;
  offerSummary?: string | null;
  idealCustomer?: string | null;
  competitors?: string[];
  existing?: string[];
}) {
  return run(async () => {
    const { user } = await currentUser();
    await rateLimit('suggest', user.id);
    try {
      return await suggestKeywords(
        {
          persona: persona.parse(input.persona),
          productName: input.productName,
          offerSummary: input.offerSummary,
          idealCustomer: input.idealCustomer,
          competitors: input.competitors ?? [],
        },
        input.existing ?? [],
      );
    } catch (err) {
      console.error('[keywords] suggestion failed', err);
      throw new ActionError('Keyword suggestions are unavailable right now.');
    }
  });
}

// ─── Create ─────────────────────────────────────────────────────────────────

const createSchema = z.object({
  name: z.string().trim().min(1).max(80),
  persona,
  websiteUrl: z.string().trim().max(300).optional().nullable(),
  productName: z.string().trim().max(120).optional().nullable(),
  offerSummary: z.string().trim().max(2000).optional().nullable(),
  idealCustomer: z.string().trim().max(1000).optional().nullable(),
  painPoints: shortList(8).default([]),
  competitors: shortList(8, 80).default([]),
  keywords: z.array(term).min(1, 'Add at least one keyword').max(50),
  negativeKeywords: z.array(term).max(30).default([]),
  platforms: z.array(z.enum(PLATFORMS)).min(1, 'Pick at least one platform'),
});

export async function createWorkspace(input: z.input<typeof createSchema>) {
  return run(async () => {
    const parsed = createSchema.safeParse(input);
    if (!parsed.success) throw new ActionError(parsed.error.issues[0]?.message ?? 'Check the form and try again.');
    const v = parsed.data;
    const { user } = await currentUser();
    const db = createAdminClient();
    const { data: profile } = await db.from('profiles').select('plan, plan_status, plan_ends_at').eq('id', user.id).single();
    const limits = planLimits(profile ? effectivePlan(profile) : 'free');
    const { count } = await db.from('workspaces').select('id', { count: 'exact', head: true }).eq('owner_id', user.id);
    if ((count ?? 0) >= limits.workspaces) {
      throw new ActionError(`Your ${limits.name} plan includes ${limits.workspaces} workspace${limits.workspaces === 1 ? '' : 's'}. Upgrade to add more.`);
    }
    const platforms = v.platforms.filter((p) => limits.platforms.includes(p));
    const { data: ws, error } = await db
      .from('workspaces')
      .insert({
        owner_id: user.id,
        name: v.name,
        persona: v.persona,
        website_url: v.websiteUrl || null,
        product_name: v.productName || null,
        offer_summary: v.offerSummary || null,
        ideal_customer: v.idealCustomer || null,
        pain_points: v.painPoints,
        competitors: v.competitors,
        platforms: platforms.length ? platforms : ['reddit', 'hackernews'],
        reply_tone: 'friendly',
      })
      .select('id')
      .single();
    if (error || !ws) throw error ?? new Error('insert failed');

    const dedupe = (list: string[]) => [...new Map(list.map((k) => [k.toLowerCase(), k])).values()];
    const rows = [
      ...dedupe(v.keywords).slice(0, limits.keywordsPerWorkspace).map((t) => ({ workspace_id: ws.id, term: t, kind: 'include' as const })),
      ...dedupe(v.negativeKeywords).map((t) => ({ workspace_id: ws.id, term: t, kind: 'exclude' as const })),
    ];
    const { error: kwErr } = await db.from('keywords').insert(rows);
    if (kwErr) throw kwErr;
    await db.from('profiles').update({ onboarded_at: new Date().toISOString() }).eq('id', user.id);
    await queueScan(db, ws.id, 'onboarding', user.id);
    revalidatePath('/app', 'layout');
    return { workspaceId: ws.id };
  });
}

// ─── Update ─────────────────────────────────────────────────────────────────

const updateSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    persona,
    website_url: z.string().trim().max(300).nullable(),
    product_name: z.string().trim().max(120).nullable(),
    offer_summary: z.string().trim().max(2000).nullable(),
    ideal_customer: z.string().trim().max(1000).nullable(),
    service_area: z.string().trim().max(200).nullable(),
    not_offered: z.string().trim().max(500).nullable(),
    pain_points: shortList(8),
    competitors: shortList(8, 80),
    reply_tone: z.enum(TONES),
    reply_signature: z.string().trim().max(200).nullable(),
    platforms: z.array(z.enum(PLATFORMS)).min(1, 'Keep at least one platform on'),
    min_score: z.number().int().min(0).max(100),
    excluded_communities: shortList(50, 80),
    alert_min_score: z.number().int().min(0).max(100),
    slack_webhook_url: z
      .string()
      .trim()
      .max(500)
      .refine((v) => v === '' || WEBHOOK_URL.test(v), 'Use a Slack or Discord webhook URL')
      .nullable(),
    email_digest: z.boolean(),
    auto_scan: z.boolean(),
  })
  .partial();

export async function updateWorkspace(workspaceId: string, patch: z.input<typeof updateSchema>) {
  return run(async () => {
    const parsed = updateSchema.safeParse(patch);
    if (!parsed.success) throw new ActionError(parsed.error.issues[0]?.message ?? 'Check the form and try again.');
    const { db, limits, workspace } = await workspaceGuard(workspaceId, { admin: true });
    const v: Database['public']['Tables']['workspaces']['Update'] = { ...parsed.data };
    if (v.platforms) {
      const blocked = v.platforms.filter((p) => !limits.platforms.includes(p));
      if (blocked.length) throw new ActionError(`${blocked.join(', ')} is available on paid plans.`);
    }
    if (v.slack_webhook_url !== undefined && v.slack_webhook_url && !limits.alerts) {
      throw new ActionError('Instant alerts are available on Pro and Agency.');
    }
    if (v.slack_webhook_url === '') v.slack_webhook_url = null;
    if (v.auto_scan !== undefined) {
      if (limits.automaticScans !== 'toggle') throw new ActionError('Choosing when to scan is on Pro and Agency. Free workspaces scan every 3 days.');
      // Switched on: the next scan is due one interval after the last one (now, if that has passed).
      if (v.auto_scan && !workspace.auto_scan) {
        const last = workspace.last_scan_at ? new Date(workspace.last_scan_at).getTime() : 0;
        v.next_scan_at = new Date(Math.max(Date.now(), last + limits.scanIntervalMinutes * 60_000)).toISOString();
      }
    }
    const { error } = await db.from('workspaces').update(v).eq('id', workspaceId);
    if (error) throw error;
    revalidatePath(`/app/${workspaceId}`, 'layout');
    return null;
  });
}

export async function deleteWorkspace(workspaceId: string, confirmName: string) {
  return run(async () => {
    const { db, user, workspace } = await workspaceGuard(workspaceId, { admin: true });
    if (workspace.owner_id !== user.id) throw new ActionError('Only the owner can delete a workspace.');
    if (confirmName.trim() !== workspace.name) throw new ActionError('Type the workspace name exactly to confirm.');
    const { error } = await db.from('workspaces').delete().eq('id', workspaceId);
    if (error) throw error;
    revalidatePath('/app', 'layout');
    return null;
  });
}

// ─── Keywords ───────────────────────────────────────────────────────────────

export async function addKeywords(workspaceId: string, terms: string[], kind: 'include' | 'exclude') {
  return run(async () => {
    const clean = [...new Map(terms.map((t) => t.trim()).filter((t) => term.safeParse(t).success).map((t) => [t.toLowerCase(), t])).values()];
    if (!clean.length) throw new ActionError('Keywords need 2–100 characters.');
    const { db, limits } = await workspaceGuard(workspaceId);
    const { data: existing } = await db.from('keywords').select('term').eq('workspace_id', workspaceId).eq('kind', kind);
    const known = new Set((existing ?? []).map((k) => k.term.trim().toLowerCase()));
    const fresh = clean.filter((t) => !known.has(t.toLowerCase()));
    if (!fresh.length) throw new ActionError('Already tracking that.');
    if (kind === 'include') {
      const room = limits.keywordsPerWorkspace - known.size;
      if (room <= 0) throw new ActionError(`Your plan tracks up to ${limits.keywordsPerWorkspace} keywords per workspace.`);
      fresh.splice(room);
    }
    const { error } = await db.from('keywords').insert(fresh.map((t) => ({ workspace_id: workspaceId, term: t, kind })));
    if (error) throw error;
    revalidatePath(`/app/${workspaceId}`, 'layout');
    return { added: fresh.length };
  });
}

export async function removeKeyword(workspaceId: string, keywordId: string) {
  return run(async () => {
    const { db } = await workspaceGuard(workspaceId);
    const { error } = await db.from('keywords').delete().eq('id', keywordId).eq('workspace_id', workspaceId);
    if (error) throw error;
    revalidatePath(`/app/${workspaceId}`, 'layout');
    return null;
  });
}

export async function suggestMoreKeywords(workspaceId: string) {
  return run(async () => {
    const { db, workspace, user } = await workspaceGuard(workspaceId);
    await rateLimit('suggest', user.id);
    const { data: existing } = await db.from('keywords').select('term').eq('workspace_id', workspaceId);
    try {
      const s = await suggestKeywords(
        {
          persona: workspace.persona,
          productName: workspace.product_name,
          offerSummary: workspace.offer_summary,
          idealCustomer: workspace.ideal_customer,
          serviceArea: workspace.service_area,
          notOffered: workspace.not_offered,
          painPoints: workspace.pain_points,
          competitors: workspace.competitors,
        },
        (existing ?? []).map((k) => k.term),
      );
      const known = new Set((existing ?? []).map((k) => k.term.toLowerCase()));
      return {
        keywords: s.keywords.filter((k) => !known.has(k.toLowerCase())),
        negativeKeywords: s.negativeKeywords.filter((k) => !known.has(k.toLowerCase())),
      };
    } catch (err) {
      console.error('[keywords] suggestion failed', err);
      throw new ActionError('Keyword suggestions are unavailable right now.');
    }
  });
}

// ─── Alerts ─────────────────────────────────────────────────────────────────

export async function sendTestAlert(workspaceId: string) {
  return run(async () => {
    const { workspace, limits } = await workspaceGuard(workspaceId, { admin: true });
    if (!limits.alerts) throw new ActionError('Instant alerts are available on Pro and Agency.');
    if (!workspace.slack_webhook_url) throw new ActionError('Save a webhook URL first.');
    await rateLimit('testAlert', workspaceId);
    try {
      await sendWebhookAlert(
        workspace.slack_webhook_url,
        workspace.name,
        [{ id: 'test', platform: 'reddit', title: 'Test alert from SignalReach', content: 'If you can read this, alerts are working.', url: null, score: 99, score_reason: 'This is a test message.', author_handle: null }],
        `${env.siteUrl()}/app/${workspaceId}/inbox`,
      );
    } catch (err) {
      throw new ActionError(`The webhook rejected the message (${(err as Error).message}).`);
    }
    return null;
  });
}

// ─── Members ────────────────────────────────────────────────────────────────

export async function inviteMember(workspaceId: string, email: string) {
  return run(async () => {
    const addr = z.string().trim().toLowerCase().email('Enter a valid email').safeParse(email);
    if (!addr.success) throw new ActionError(addr.error.issues[0].message);
    const { db, user, limits } = await workspaceGuard(workspaceId, { admin: true });
    await rateLimit('invite', user.id);
    const [{ count: members }, { count: invites }] = await Promise.all([
      db.from('workspace_members').select('user_id', { count: 'exact', head: true }).eq('workspace_id', workspaceId),
      db.from('workspace_invites').select('id', { count: 'exact', head: true }).eq('workspace_id', workspaceId).is('accepted_at', null),
    ]);
    if ((members ?? 0) + (invites ?? 0) >= limits.seats) {
      throw new ActionError(limits.seats === 1 ? 'Team seats are available on the Agency plan.' : `Your plan includes ${limits.seats} seats.`);
    }
    const { data: existing } = await db.from('profiles').select('id').eq('email', addr.data).maybeSingle();
    if (existing) {
      const { error } = await db.from('workspace_members').upsert({ workspace_id: workspaceId, user_id: existing.id, role: 'member' }, { ignoreDuplicates: true });
      if (error) throw error;
    } else {
      const { error } = await db.from('workspace_invites').insert({ workspace_id: workspaceId, email: addr.data, invited_by: user.id });
      if (error && !error.message.includes('duplicate')) throw error;
      // Sends Supabase's invite email; the signup trigger then attaches them to this workspace.
      await db.auth.admin.inviteUserByEmail(addr.data, { redirectTo: `${env.siteUrl()}/auth/callback?next=/app/${workspaceId}/inbox` }).catch((e) => console.error('[invite] email failed', e));
    }
    revalidatePath(`/app/${workspaceId}/settings`);
    return { joinedNow: !!existing };
  });
}

export async function removeMember(workspaceId: string, userId: string) {
  return run(async () => {
    const { db, workspace } = await workspaceGuard(workspaceId, { admin: true });
    if (userId === workspace.owner_id) throw new ActionError("The owner can't be removed.");
    await db.from('workspace_members').delete().eq('workspace_id', workspaceId).eq('user_id', userId);
    revalidatePath(`/app/${workspaceId}/settings`);
    return null;
  });
}

export async function revokeInvite(workspaceId: string, inviteId: string) {
  return run(async () => {
    const { db } = await workspaceGuard(workspaceId, { admin: true });
    await db.from('workspace_invites').delete().eq('id', inviteId).eq('workspace_id', workspaceId);
    revalidatePath(`/app/${workspaceId}/settings`);
    return null;
  });
}
