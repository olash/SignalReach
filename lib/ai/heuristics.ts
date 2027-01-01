import { NOT_PERMANENT } from '@/lib/pipeline/quality';
import { PLATFORM_META, type Platform } from '@/lib/platforms';
import { finalizeDraft } from './prompts';
import type { Intent, OfferExtraction, OfferProfile, PostToScore, ScoreResult, Tone } from './types';

// Rule-based stand-ins for the LLM. Used in demo mode, in tests, and as a fallback when the
// model call fails, so a scan never loses posts because the AI provider had a bad minute.

const RULES: { re: RegExp; points: number; intent?: Intent }[] = [
  { re: /\b(looking for|searching for|in the market for)\b/i, points: 30, intent: 'recommendation' },
  { re: /\b(can|could) (anyone|someone|you) recommend\b|\brecommendations?\b|\bany suggestions\b/i, points: 30, intent: 'recommendation' },
  { re: /\balternatives? (to|for)\b|\bswitch(ing)? (from|away)\b/i, points: 28, intent: 'competitor_pain' },
  { re: /\b(we're|we are|i'm|i am) hiring\b|\bhire (a|an)\b|\bcontract (work|role)\b|\bneed (a|an) (freelancer|agency|consultant|developer|designer)\b/i, points: 30, intent: 'hiring' },
  { re: /\b(budget|per month|\/mo|pricing|price|pay for|willing to pay)\b/i, points: 15, intent: 'buying' },
  { re: /\b(by friday|this week|asap|urgent|deadline|need to decide)\b/i, points: 12, intent: 'buying' },
  { re: /\b(doubled|too expensive|support is|frustrat|terrible|clunky|outgrown|fed up)\b/i, points: 15, intent: 'competitor_pain' },
  { re: /\b(how do (you|i|we)|anyone (have|know|use)|what('s| is) your (stack|setup))\b/i, points: 15, intent: 'question' },
  { re: /\?/, points: 6 },
];

const NEGATIVE: RegExp[] = [
  /\b(i|we) (just )?(launched|built|made|shipped)\b/i,
  /\b(offering|open to new clients|for hire|portfolio in bio|dm me for|check out my)\b/i,
  /\b(hot take|overrated|not selling anything|nerding out)\b/i,
];

// Words too common to say anything about relevance ("we build fast tools for small teams").
const STOP = new Set(
  ('about after also and any are around because been best better build built business can company could does doing done each easy even every fast from '
  + 'get good great have help helps into just know like make makes making many more most much need needs new only other our out over people really '
  + 'simple small some stage start still such team teams than that the their them then there these they thing things this those time tool tools very '
  + 'want what when where which while who why will with without work works would year years you your early include included includes').split(' '),
);

function stem(word: string): string {
  return word.length > 4 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word;
}

function words(text: string): string[] {
  return (text.toLowerCase().match(/[a-z][a-z0-9+.#-]*[a-z0-9+#]|[a-z]/g) ?? []).map(stem);
}

/** The distinctive words of an offer: what you sell, who for, which problems and competitors. */
export function offerTerms(offer: OfferProfile): Set<string> {
  const text = [offer.productName, offer.offerSummary, offer.idealCustomer, ...(offer.painPoints ?? []), ...(offer.competitors ?? [])].filter(Boolean).join(' ');
  return new Set(words(text).filter((w) => w.length >= 4 && !STOP.has(w)));
}

/**
 * Pass the offer to judge relevance as well as intent. Without it (demo mode, whose sample posts
 * are invented around the keyword) only the intent rules apply.
 */
export function heuristicScore(post: PostToScore, offer?: OfferProfile): ScoreResult {
  if (PLATFORM_META[post.platform].outreach) return listingScore(post, offer);
  const text = `${post.title ?? ''}\n${post.content}`;
  let score = 22;
  const intents = new Map<Intent, number>();
  for (const r of RULES) {
    if (r.re.test(text)) {
      score += r.points;
      if (r.intent) intents.set(r.intent, (intents.get(r.intent) ?? 0) + r.points);
    }
  }
  const negative = NEGATIVE.some((re) => re.test(text));
  if (negative) score = Math.min(score, 12);
  // Relevance: a post can sound like a buyer and still have nothing to do with what you sell.
  const terms = offer ? offerTerms(offer) : null;
  let offTopic = false;
  if (terms && terms.size >= 3 && !negative) {
    const postWords = new Set(words(text));
    const overlap = [...terms].filter((t) => postWords.has(t)).length;
    if (overlap === 0) {
      offTopic = true;
      score = Math.min(score, 45);
    } else if (overlap === 1) score = Math.min(score, 72);
    else score += overlap >= 3 ? 12 : 6;
  }
  score = Math.max(0, Math.min(98, score));
  const intent: Intent = negative
    ? 'other'
    : ([...intents.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'other');
  const reason = negative
    ? 'Author appears to be promoting or offering something, not looking to buy.'
    : offTopic
      ? 'Matches your keywords but mentions nothing you offer.'
      : score >= 80
      ? 'Explicitly asking for a solution, with clear buying signals.'
      : score >= 60
        ? 'Describes a relevant problem and is open to options.'
        : score >= 40
          ? 'On-topic discussion without a clear need yet.'
          : 'Mentions the topic only in passing.';
  return { id: post.id, score, intent, reason };
}

/**
 * Job listings and company news: no one is asking, so fit is all there is. A contract role in
 * the business's field scores highest; news is worth a look, not a reply.
 */
function listingScore(post: PostToScore, offer?: OfferProfile): ScoreResult {
  const text = `${post.title ?? ''}\n${post.content}`;
  const terms = offer ? offerTerms(offer) : null;
  const overlap = terms && terms.size >= 3 ? [...terms].filter((t) => new Set(words(text)).has(t)).length : 1;
  if (post.platform === 'jobs') {
    const contract = NOT_PERMANENT.test(post.title ?? '');
    const base = offer?.persona === 'saas' ? 35 : offer?.persona === 'agency' ? 62 : contract ? 76 : 50;
    const score = overlap === 0 ? Math.min(base, 40) : base + (contract && offer?.persona !== 'freelancer' ? 8 : 0);
    const reason = contract ? 'Hiring on contract for work you do.' : 'Hiring for work you do: they may take outside help while they hire.';
    return { id: post.id, score, intent: 'hiring', reason: overlap === 0 ? 'A role outside what you offer.' : reason };
  }
  const score = overlap === 0 ? 30 : 55;
  return { id: post.id, score, intent: 'other', reason: 'A company at a moment it may need help: new funding, a launch or an expansion.' };
}

/** "I design onboarding flows for SaaS" from the offer summary, falling back to the name. */
function serviceLine(offer: OfferProfile): string {
  const first = (offer.offerSummary ?? '').split(/(?<=[.!?])\s/)[0]?.trim().replace(/[.!?]+$/, '');
  if (first && first.length <= 140) {
    if (/^i\b/i.test(first)) return `I${first.slice(1)}`;
    if (/^we\b/i.test(first)) return `w${first.slice(1)}`;
    return `I work on ${first.charAt(0).toLowerCase()}${first.slice(1)}`;
  }
  return offer.productName ? `I run ${offer.productName}` : 'I do this kind of work';
}

export function heuristicDraft(opts: {
  offer: OfferProfile;
  platform: Platform;
  tone: Tone;
  post: { content: string; authorName: string | null };
  signature?: string | null;
  variant?: number;
}): string {
  const name = opts.offer.productName || 'what I work on';
  const who = opts.post.authorName?.split(' ')[0];
  const openers = [
    `${who ? `Hey ${who} — ` : ''}been in a very similar spot, so this one caught my eye.`,
    `${who ? `${who}, ` : ''}the detail about your timeline matters a lot here.`,
    `Quick thought from someone who deals with this every week:`,
  ];
  const helpByTone: Record<Tone, string> = {
    friendly: 'What helped us most was writing down the one workflow that hurts today and testing options against just that.',
    professional: 'A useful filter is to shortlist options against the single workflow that costs your team the most time today.',
    direct: "Honestly, most tools look the same in demos — judge them on the one workflow that's actually breaking for you.",
    expert: 'In practice, the deciding factor is usually how well a tool handles your highest-volume workflow, not the feature list.',
  };
  const disclosure =
    opts.offer.persona === 'saas'
      ? `Full disclosure, I built ${name}, which is aimed at exactly this — happy to share how others set it up.`
      : (() => {
          const line = serviceLine(opts.offer);
          const we = /^we\b/.test(line);
          return `Full disclosure, ${line}, so ${we ? "we're" : "I'm"} happy to share how ${we ? 'we' : 'I'}'d approach it, no strings attached.`;
        })();
  if (PLATFORM_META[opts.platform].outreach) return outreachDraft(opts);
  const close = 'What does your current setup look like?';
  const opener = openers[(opts.variant ?? 0) % openers.length];
  let text = `${opener} ${helpByTone[opts.tone]} ${disclosure} ${close}`;
  if (opts.signature) text += `\n${opts.signature}`;
  if (text.length > PLATFORM_META[opts.platform].replyLimit) {
    text = `${opener} ${disclosure} ${close}`;
  }
  return finalizeDraft(text, opts.platform);
}

/** A short note to a company about its job listing or its news. */
function outreachDraft(opts: Parameters<typeof heuristicDraft>[0]): string {
  const company = opts.post.authorName?.trim();
  const line = opts.offer.persona === 'saas' ? `I built ${opts.offer.productName || 'a tool for this'}` : serviceLine(opts.offer);
  const we = /^we\b/.test(line);
  const seen =
    opts.platform === 'jobs'
      ? `Hi${company ? ` ${company} team` : ''}, I saw the role you posted.`
      : `Hi${company ? ` ${company} team` : ''}, I saw the news.`;
  const offer =
    opts.platform === 'jobs'
      ? `${line}, and ${we ? 'we' : 'I'} could take on the work on a contract basis, or cover it until the hire starts.`
      : `${line}, and teams at this stage often need help with exactly that.`;
  let text = `${seen} ${offer} Would a 15-minute call next week be useful?`;
  if (opts.signature) text += `\n${opts.signature}`;
  return finalizeDraft(text, opts.platform);
}

export function heuristicOffer(persona: OfferProfile['persona'], websiteText: string, url: string): OfferExtraction {
  const host = (() => {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return url;
    }
  })();
  const name = host.split('.')[0];
  const productName = name ? name.charAt(0).toUpperCase() + name.slice(1) : null;
  const firstSentence = websiteText.replace(/\s+/g, ' ').split(/(?<=[.!?])\s/)[0]?.slice(0, 240) ?? '';
  const topic = persona === 'saas' ? 'software' : 'services';
  return {
    productName,
    offerSummary: firstSentence || `${productName} provides ${topic} for growing teams.`,
    idealCustomer: persona === 'saas' ? 'Founders and operators at small B2B companies.' : 'Startups and small businesses that need expert help.',
    painPoints: ['Too much manual work', 'Hard to find the right tool', 'Current solution is expensive'],
    competitors: [],
    suggestedKeywords:
      persona === 'saas'
        ? [`looking for a ${name} alternative`, 'can anyone recommend a tool', 'best tool for small teams', 'switching from spreadsheets']
        : ['looking for a freelancer', 'need help with our website', 'recommend an agency', 'hiring a contractor'],
    negativeKeywords: ['for hire', 'my portfolio', 'i just launched'],
  };
}

export function heuristicKeywords(offer: OfferProfile): { keywords: string[]; negativeKeywords: string[] } {
  const competitorKeywords = (offer.competitors ?? []).slice(0, 3).map((c) => `alternative to ${c}`);
  // Short pain points ("low trial conversion") are exactly what people post about.
  const painKeywords = (offer.painPoints ?? []).filter((p) => p.split(/\s+/).length <= 5).slice(0, 3).map((p) => p.toLowerCase());
  const generic: Record<OfferProfile['persona'], string[]> = {
    saas: ['recommend a tool', 'software recommendations', 'switching from'],
    freelancer: ['looking for a freelancer', 'hiring a contractor', 'need someone to help'],
    agency: ['recommend an agency', 'looking for an agency', 'agency recommendations'],
  };
  const all = [...competitorKeywords, ...painKeywords, ...generic[offer.persona]];
  return {
    keywords: [...new Map(all.map((k) => [k.toLowerCase(), k])).values()].slice(0, 10),
    negativeKeywords: ['for hire', 'my portfolio', 'i just launched'],
  };
}
