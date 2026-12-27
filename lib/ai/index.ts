import { env } from '@/lib/env';
import type { Platform } from '@/lib/platforms';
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
  type Tone,
} from './types';

export * from './types';

export function aiMode(): 'gemini' | 'heuristic' {
  return !env.demoMode() && env.geminiApiKey() ? 'gemini' : 'heuristic';
}

const BATCH = 15;

/**
 * Score posts for buying intent. Batches posts to keep cost down; any batch the model fails
 * on falls back to heuristic scores so the scan still completes.
 */
export async function scorePosts(
  offer: OfferProfile,
  posts: PostToScore[],
): Promise<{ results: Map<string, ScoreResult>; usedFallback: boolean }> {
  const results = new Map<string, ScoreResult>();
  if (posts.length === 0) return { results, usedFallback: false };
  // Demo posts are invented around the keyword, so only real posts get the relevance check.
  const relevanceOffer = env.demoMode() ? undefined : offer;
  if (aiMode() === 'heuristic') {
    for (const p of posts) results.set(p.id, heuristicScore(p, relevanceOffer));
    return { results, usedFallback: false };
  }
  let usedFallback = false;
  await mapWithConcurrency(chunk(posts, BATCH), 3, async (batch) => {
    // Short positional ids keep the prompt small and the mapping unambiguous.
    const aliased = batch.map((p, i) => ({ ...p, id: `p${i + 1}` }));
    try {
      const raw = (await geminiJson({
        system: SCORING_SYSTEM,
        prompt: buildScoringPrompt(offer, aliased),
        schema: SCORING_SCHEMA,
        model: env.geminiScoringModel(),
        temperature: 0,
      })) as { results?: unknown[] };
      const byAlias = new Map<string, ScoreResult>();
      for (const r of raw.results ?? []) {
        const parsed = scoreResultSchema.safeParse(r);
        if (parsed.success) byAlias.set(parsed.data.id, parsed.data);
      }
      batch.forEach((p, i) => {
        const r = byAlias.get(`p${i + 1}`);
        if (r) results.set(p.id, { ...r, id: p.id });
        else {
          usedFallback = true;
          results.set(p.id, heuristicScore(p, relevanceOffer));
        }
      });
    } catch (err) {
      console.error('[ai] scoring batch failed, using heuristics:', (err as Error).message);
      usedFallback = true;
      for (const p of batch) results.set(p.id, heuristicScore(p, relevanceOffer));
    }
  });
  return { results, usedFallback };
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
