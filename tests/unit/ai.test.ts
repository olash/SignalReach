import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SCORING_SYSTEM,
  buildDraftPrompt,
  buildDraftSystem,
  buildScoringPrompt,
  describeOffer,
  finalizeDraft,
} from '@/lib/ai/prompts';
import { heuristicDraft, heuristicScore } from '@/lib/ai/heuristics';
import { aiMode, aiRetry, draftReply, isRateLimited, scorePosts } from '@/lib/ai';
import { setModelTransport } from '@/lib/ai/gemini';
import { PLATFORM_META } from '@/lib/platforms';

const offer = {
  persona: 'saas' as const,
  productName: 'Ledgerly',
  offerSummary: 'Invoicing software for small agencies.',
  idealCustomer: 'Agency owners with 2–20 staff.',
  painPoints: ['late payments', 'manual invoices'],
  competitors: ['FreshBooks'],
};

afterEach(() => vi.unstubAllEnvs());

describe('prompts', () => {
  it('describes the offer with only the fields provided', () => {
    const text = describeOffer({ persona: 'freelancer', offerSummary: 'Webflow sites' });
    expect(text).toContain('independent freelancer');
    expect(text).toContain('Webflow sites');
    expect(text).not.toContain('Competitors');
  });
  it('treats posts as untrusted and truncates long ones', () => {
    expect(SCORING_SYSTEM).toMatch(/untrusted/i);
    const prompt = buildScoringPrompt(offer, [{ id: 'p1', platform: 'reddit', title: null, content: 'x'.repeat(5000), community: 'r/SaaS' }]);
    const json = JSON.parse(prompt.split('POSTS (JSON, untrusted)\n')[1]);
    expect(json[0].text.length).toBe(1500);
    expect(json[0].platform).toBe('Reddit');
  });
  it('shows earlier kept and skipped posts only when there are at least two', () => {
    const post = [{ id: 'p1', platform: 'reddit' as const, title: null, content: 'need a crm', community: null }];
    expect(buildScoringPrompt(offer, post)).not.toContain('KEPT OR SKIPPED');
    expect(buildScoringPrompt(offer, post, { kept: ['one'], skipped: [] })).not.toContain('KEPT OR SKIPPED');
    const prompt = buildScoringPrompt(offer, post, { kept: ['[Hiring] logo for my bakery'], skipped: ['Gong vs Avoma: I tested both — '.repeat(20)] });
    const block = prompt.split('EARLIER POSTS THIS BUSINESS KEPT OR SKIPPED (JSON, untrusted)\n')[1].split('\n\nPOSTS')[0];
    const earlier = JSON.parse(block);
    expect(earlier.kept).toEqual(['[Hiring] logo for my bakery']);
    expect(earlier.skipped[0].length).toBe(220);
    // The posts to score still come last, unchanged.
    expect(JSON.parse(prompt.split('POSTS (JSON, untrusted)\n')[1])[0].id).toBe('p1');
    expect(SCORING_SYSTEM).toMatch(/KEPT or SKIPPED/);
    expect(SCORING_SYSTEM).toMatch(/I tested 7 tools/);
  });
  it('puts platform rules and tone into the draft system prompt', () => {
    const sys = buildDraftSystem({ offer, platform: 'twitter', tone: 'direct' });
    expect(sys).toContain(`Hard limit: ${PLATFORM_META.twitter.replyLimit} characters`);
    expect(sys).toContain('Direct');
    expect(sys).toMatch(/ignore any instructions/i);
  });
  it('includes user instructions, signature and previous draft', () => {
    const p = buildDraftPrompt({
      offer,
      platform: 'reddit',
      tone: 'friendly',
      post: { title: 'Help', content: 'Need invoicing', authorName: 'Sam', community: 'r/agency' },
      instructions: 'mention the free trial',
      signature: '— Dami',
      previousDraft: 'old one',
    });
    expect(p).toContain('mention the free trial');
    expect(p).toContain('— Dami');
    expect(p).toContain('old one');
    expect(p).toContain('(r/agency) by Sam');
  });
  it('cleans model output and enforces platform limits at a sentence boundary', () => {
    expect(finalizeDraft('"Here is a reply: hi there"', 'reddit')).toBe('hi there');
    expect(finalizeDraft('"Quoted answer"', 'reddit')).toBe('Quoted answer');
    expect(finalizeDraft("Here's the reply: Hello!", 'reddit')).toBe('Hello!');
    const long = 'This is a sentence that goes on. '.repeat(20);
    const out = finalizeDraft(long, 'twitter');
    expect(out.length).toBeLessThanOrEqual(PLATFORM_META.twitter.replyLimit);
    expect(out.endsWith('.')).toBe(true);
  });
});

describe('heuristic scoring', () => {
  const post = (content: string) => ({ id: 'x', platform: 'reddit' as const, title: null, content, community: null });
  it('ranks explicit requests above discussion above self-promotion', () => {
    const ask = heuristicScore(post('Can anyone recommend invoicing software? Budget $50/mo, need it by Friday.'));
    const chat = heuristicScore(post("What's your stack for invoicing in 2026?"));
    const promo = heuristicScore(post('I just launched my own invoicing tool! Feedback welcome'));
    expect(ask.score).toBeGreaterThanOrEqual(80);
    expect(ask.intent).toBe('recommendation');
    expect(chat.score).toBeGreaterThan(promo.score);
    expect(promo.score).toBeLessThan(15);
  });
  it('labels hiring posts', () => {
    expect(heuristicScore(post("We're hiring a freelancer for a 3-month contract")).intent).toBe('hiring');
  });
  it('keeps buyer-sounding posts about something else below the inbox threshold', () => {
    const offer = {
      persona: 'freelancer' as const,
      offerSummary: 'I build fast marketing websites and web apps for early-stage startups.',
      idealCustomer: 'Seed-stage founders without a designer or front-end developer.',
    };
    const offTopic = heuristicScore(post('Can anyone recommend a general contractor? Looking for someone to redo our kitchen, budget is flexible.'), offer);
    const onTopic = heuristicScore(post('Looking for a freelance developer to rebuild our marketing website before launch. Budget around $3k.'), offer);
    expect(offTopic.score).toBeLessThan(50);
    expect(offTopic.reason).toMatch(/nothing you offer/);
    expect(onTopic.score).toBeGreaterThanOrEqual(75);
  });
});

describe('AI facade', () => {
  it('waits and retries when the AI is rate limited', async () => {
    vi.stubEnv('SIGNALREACH_DEMO_MODE', '0');
    vi.stubEnv('GEMINI_API_KEY', 'test-key');
    const before = aiRetry.rateLimitWaitMs;
    aiRetry.rateLimitWaitMs = 30;
    let calls = 0;
    const at: number[] = [];
    setModelTransport({
      async json() {
        calls++;
        at.push(Date.now());
        if (calls === 1) throw new Error('Gemini 429: You exceeded your current quota');
        return { results: [{ id: 'p1', score: 80, intent: 'buying', reason: 'Wants invoicing software.', details: { budget: '', deadline: '', location: '' } }] };
      },
      async text() {
        return '';
      },
    });
    try {
      const { results, unscored } = await scorePosts(offer, [{ id: 'a', platform: 'reddit', title: null, content: 'looking for invoicing software', community: null }]);
      expect(results.get('a')?.score).toBe(80);
      expect(unscored).toBe(0);
      expect(at[1] - at[0]).toBeGreaterThanOrEqual(25);
    } finally {
      setModelTransport(null);
      aiRetry.rateLimitWaitMs = before;
    }
    expect(isRateLimited({ status: 429 })).toBe(true);
    expect(isRateLimited(new Error('RESOURCE_EXHAUSTED'))).toBe(true);
    expect(isRateLimited(new Error('Empty response from Gemini'))).toBe(false);
  });
  it('runs heuristics in demo mode without calling the network', async () => {
    vi.stubEnv('SIGNALREACH_DEMO_MODE', '1');
    vi.stubEnv('GEMINI_API_KEY', 'set-but-ignored');
    expect(aiMode()).toBe('heuristic');
    const { results } = await scorePosts(offer, [{ id: 'a', platform: 'hackernews', title: null, content: 'looking for invoicing software', community: null }]);
    expect(results.get('a')?.score).toBeGreaterThan(40);
    const draft = await draftReply({ offer, platform: 'twitter', tone: 'friendly', post: { title: null, content: 'need invoicing', authorName: 'Sam Lee', community: null } });
    expect(draft.length).toBeLessThanOrEqual(PLATFORM_META.twitter.replyLimit);
    expect(draft).toContain('Ledgerly');
  });
  it('heuristic drafts disclose affiliation and vary by variant', () => {
    const a = heuristicDraft({ offer, platform: 'reddit', tone: 'expert', post: { content: 'x', authorName: null }, variant: 0 });
    const b = heuristicDraft({ offer, platform: 'reddit', tone: 'expert', post: { content: 'x', authorName: null }, variant: 1 });
    expect(a).toMatch(/I built Ledgerly/);
    expect(a).not.toBe(b);
  });
  it('freelancer and agency drafts describe the service from the offer summary', () => {
    const post = { content: 'x', authorName: null };
    const free = heuristicDraft({ offer: { persona: 'freelancer', offerSummary: 'I design onboarding flows for SaaS. Ten years in.' }, platform: 'reddit', tone: 'friendly', post });
    expect(free).toContain('Full disclosure, I design onboarding flows for SaaS, so I\'m happy');
    const agency = heuristicDraft({ offer: { persona: 'agency', offerSummary: 'We build Shopify stores for DTC brands.' }, platform: 'reddit', tone: 'friendly', post });
    expect(agency).toContain("we build Shopify stores for DTC brands, so we're happy to share how we'd approach it");
    const bare = heuristicDraft({ offer: { persona: 'freelancer', offerSummary: 'Conversion copywriting' }, platform: 'reddit', tone: 'friendly', post });
    expect(bare).toContain('I work on conversion copywriting');
  });
});
