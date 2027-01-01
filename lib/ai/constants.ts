// Plain values shared with the browser. Kept apart from types.ts so client bundles don't load Zod.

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
