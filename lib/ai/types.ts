import { z } from 'zod';
import type { Platform } from '@/lib/platforms';

export const INTENTS = ['buying', 'recommendation', 'hiring', 'competitor_pain', 'question', 'other'] as const;
export type Intent = (typeof INTENTS)[number];

export const TONES = ['friendly', 'professional', 'direct', 'expert'] as const;
export type Tone = (typeof TONES)[number];

export const TONE_LABELS: Record<Tone, { label: string; description: string }> = {
  friendly: { label: 'Friendly', description: 'Warm and casual, like a helpful peer. First person, light humour is fine.' },
  professional: { label: 'Professional', description: 'Polished and concise. No slang, no emoji. Lead with value.' },
  direct: { label: 'Direct', description: 'Confident and to the point. Offers a clear opinion, respectfully challenges assumptions.' },
  expert: { label: 'Expert', description: 'Calm subject-matter expert. Shares a specific, practical insight before anything else.' },
};

export type Persona = 'freelancer' | 'agency' | 'saas';

export interface OfferProfile {
  persona: Persona;
  productName?: string | null;
  offerSummary?: string | null;
  idealCustomer?: string | null;
  painPoints?: string[];
  competitors?: string[];
}

export interface PostToScore {
  id: string;
  platform: Platform;
  title: string | null;
  content: string;
  community: string | null;
}

export const scoreResultSchema = z.object({
  id: z.string(),
  score: z.coerce.number().int().min(0).max(100),
  intent: z.enum(INTENTS).catch('other'),
  reason: z.string().max(400).catch(''),
});
export type ScoreResult = z.infer<typeof scoreResultSchema>;

export const offerExtractionSchema = z.object({
  productName: z.string().max(120).nullable().catch(null),
  offerSummary: z.string().max(2000).catch(''),
  idealCustomer: z.string().max(1000).catch(''),
  painPoints: z.array(z.string().max(200)).max(8).catch([]),
  competitors: z.array(z.string().max(80)).max(8).catch([]),
  suggestedKeywords: z.array(z.string().max(100)).max(15).catch([]),
  negativeKeywords: z.array(z.string().max(100)).max(10).catch([]),
});
export type OfferExtraction = z.infer<typeof offerExtractionSchema>;

export const keywordSuggestionSchema = z.object({
  keywords: z.array(z.string().max(100)).max(15).catch([]),
  negativeKeywords: z.array(z.string().max(100)).max(10).catch([]),
});
export type KeywordSuggestion = z.infer<typeof keywordSuggestionSchema>;
