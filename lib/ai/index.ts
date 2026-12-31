import { env } from '@/lib/env';
import type { Platform } from '@/lib/platforms';
import type { RawPlan } from '@/lib/pipeline/search-plan';
import { chunk, mapWithConcurrency } from '@/lib/utils';
import { geminiJson, geminiText } from './gemini';
import { heuristicDraft, heuristicKeywords, heuristicOffer, heuristicScore } from './heuristics';
import {
  KEYWORD_SCHEMA,
  KEYWORD_SYSTEM,
  OFFER_SCHEMA,
  OFFER_SYSTEM,
  SCORING_SCHEMA,
  SCORING_SYSTEM,
  SEARCH_PLAN_SCHEMA,
  SEARCH_PLAN_SYSTEM,
  buildSearchPlanPrompt,
  buildDraftPrompt,
  buildDraftSystem,
  buildKeywordPrompt,
  buildOfferPrompt,
  buildScoringPrompt,
  finalizeDraft,
} from './prompts';
import {
  keywordSuggestionSchema,
  offerExtractionSchema,
  scoreResultSchema,
  type KeywordSuggestion,
  type OfferExtraction,
  type OfferProfile,
  type PostToScore,
  type ScoreResult,
  type ScoringExamples,
  type Tone,
} from './types';

export * from './types';

export function aiMode(): 'gemini' | 'heuristic' {
  return !env.demoMode() && env.geminiApiKey() ? 'gemini' : 'heuristic';
}

const BATCH = 15;

/** How long to wait before retrying when the AI says too many requests (per-minute quotas reset quickly). */
export const aiRetry = { rateLimitWaitMs: 20_000 };

/** True for "too many requests" from the AI provider (HTTP 429 / RESOURCE_EXHAUSTED). */
export function isRateLimited(err: unknown): boolean {
  if ((err as { status?: unknown })?.status === 429) return true;
  return /\b429\b|RESOURCE_EXHAUSTED|exceeded your current quota/i.test((err as Error)?.message ?? '');
}

/**
 * Score posts for buying intent. Batches posts to keep cost down. A post the model can't score
 * after one retry gets no result: the caller stores it unscored and retries it later.
 */
export async function scorePosts(
  offer: OfferProfile,
  posts: PostToScore[],
  examples?: ScoringExamples,
): Promise<{ results: Map<string, ScoreResult>; unscored: number }> {
  const results = new Map<string, ScoreResult>();
  if (posts.length === 0) return { results, unscored: 0 };
  // Demo posts are invented around the keyword, so only real posts get the relevance check.
  const relevanceOffer = env.demoMode() ? undefined : offer;
  if (aiMode() === 'heuristic') {
    for (const p of posts) results.set(p.id, heuristicScore(p, relevanceOffer));
    return { results, unscored: 0 };
  }
  let unscored = 0;
  await mapWithConcurrency(chunk(posts, BATCH), 3, async (batch) => {
    // Short positional ids keep the prompt small and the mapping unambiguous.
    const aliased = batch.map((p, i) => ({ ...p, id: `p${i + 1}` }));
    let missing = batch.map((_, i) => i);
    // One retry, for the posts the first answer missed. Anything still missing is stored
    // unscored and retried on the next scan: a made-up score could hide a real lead.
    for (let attempt = 0; attempt < 2 && missing.length > 0; attempt++) {
      try {
        const subset = missing.map((i) => aliased[i]);
        const raw = (await geminiJson({
          system: SCORING_SYSTEM,
          prompt: buildScoringPrompt(offer, subset, examples),
          schema: SCORING_SCHEMA,
          model: env.geminiScoringModel(),
          temperature: 0,
        })) as { results?: unknown[] };
        const byAlias = new Map<string, ScoreResult>();
        for (const r of raw.results ?? []) {
          const parsed = scoreResultSchema.safeParse(r);
          if (parsed.success) byAlias.set(parsed.data.id, parsed.data);
        }
        missing = missing.filter((i) => {
          const r = byAlias.get(`p${i + 1}`);
          if (!r) return true;
          results.set(batch[i].id, { ...r, id: batch[i].id });
          return false;
        });
      } catch (err) {
        console.error(`[ai] scoring batch failed (attempt ${attempt + 1}):`, (err as Error).message.slice(0, 300));
        // Rate limits are per minute: retrying straight away fails again, so wait first.
        if (attempt === 0 && isRateLimited(err)) await new Promise((r) => setTimeout(r, aiRetry.rateLimitWaitMs));
      }
    }
    unscored += missing.length;
  });
  return { results, unscored };
}

export async function draftReply(input: {
  offer: OfferProfile;
  platform: Platform;
  tone: Tone;
  post: { title: string | null; content: string; authorName: string | null; community: string | null };
  instructions?: string | null;
  signature?: string | null;
  previousDraft?: string | null;
  variant?: number;
}): Promise<string> {
  if (aiMode() === 'heuristic') {
    return heuristicDraft({ ...input, variant: input.variant });
  }
  const raw = await geminiText({
    system: buildDraftSystem(input),
    prompt: buildDraftPrompt(input),
    temperature: 0.8,
  });
  return finalizeDraft(raw, input.platform);
}

export async function extractOfferProfile(
  persona: OfferProfile['persona'],
  websiteText: string,
  url: string,
): Promise<OfferExtraction> {
  if (aiMode() === 'heuristic') return heuristicOffer(persona, websiteText, url);
  const raw = await geminiJson({
    system: OFFER_SYSTEM,
    prompt: buildOfferPrompt(persona, websiteText, url),
    schema: OFFER_SCHEMA,
    temperature: 0.3,
  });
  const parsed = offerExtractionSchema.parse(raw);
  return { ...parsed, productName: parsed.productName?.trim() || null };
}

export async function suggestKeywords(offer: OfferProfile, existing: string[] = []): Promise<KeywordSuggestion> {
  if (aiMode() === 'heuristic') return heuristicKeywords(offer);
  const raw = await geminiJson({
    system: KEYWORD_SYSTEM,
    prompt: buildKeywordPrompt(offer, existing),
    schema: KEYWORD_SCHEMA,
    temperature: 0.5,
  });
  return keywordSuggestionSchema.parse(raw);
}

/**
 * Asks the AI for short search terms, competitor names and communities for a workspace's
 * keywords. Returns null without AI or when the call fails; the caller then uses the rules plan.
 */
export async function suggestSearchPlan(offer: OfferProfile, keywords: readonly string[]): Promise<RawPlan | null> {
  if (aiMode() === 'heuristic' || keywords.length === 0) return null;
  try {
    return (await geminiJson({
      system: SEARCH_PLAN_SYSTEM,
      prompt: buildSearchPlanPrompt(offer, keywords),
      schema: SEARCH_PLAN_SCHEMA,
      temperature: 0.3,
    })) as RawPlan;
  } catch (err) {
    console.error('[ai] search plan failed, using rules:', (err as Error).message);
    return null;
  }
}
