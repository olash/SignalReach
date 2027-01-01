// The search plan: what each scan actually searches for.
//
// Users type keywords like "looking for a branding agency" or "how to prepare for sales calls
// quickly". Searched literally, most networks return nothing: their search wants every word.
// Buyers don't write the keyword; they name what they want in two or three words ("brand
// designer", "logo", "call prep tool") or name a competitor ("Otter"). So each keyword is
// expanded into a few short terms, competitors are reduced to the names people say, and a few
// communities where these buyers ask for things are picked. Every platform builds its own
// queries from the plan, and the local matcher accepts any of the terms.
//
// The plan is built once (by the AI when it is configured, by rules otherwise) and stored on
// the workspace with a key of its inputs, so it is rebuilt only when the offer or keywords change.

import { createHash } from 'node:crypto';
import type { Persona } from '@/lib/ai/types';
import { keywordTokens, normalize, parseKeyword, type KeywordTerms } from './matching';

/** Bump to rebuild every stored plan after changing how plans are made. */
export const PLAN_VERSION = 1;

export interface SearchPlan {
  v: number;
  /** Hash of the inputs. A plan whose key differs from the workspace's current inputs is stale. */
  key: string;
  source: 'ai' | 'rules';
  /** When the plan was made. A keyword's first search after this is a deep one. */
  builtAt: string;
  /** Each user keyword with the short terms searched for it. */
  topics: KeywordTerms[];
  /** Competitor names as people write them: "Otter", not "Otter.ai". */
  competitors: string[];
  /** Subreddits (without "r/") where these buyers post requests. */
  subreddits: string[];
  /**
   * The kind of company that buys, as news headlines name it ("fintech", "restaurant"), for
   * company news. Plans made before it existed have none: see planAudience.
   */
  audience?: string[];
  /**
   * Job titles a company posts when it needs this business ("Brand Designer", "Account
   * Executive"), for hiring signals. Plans made before it existed have none: see planRoles.
   */
  roles?: string[];
}

export interface PlanInput {
  persona: Persona;
  productName?: string | null;
  offerSummary?: string | null;
  idealCustomer?: string | null;
  painPoints?: readonly string[];
  competitors?: readonly string[];
  keywords: readonly string[];
}

/** What the AI returns, before cleaning. */
export interface RawPlan {
  topics?: { keyword?: string; terms?: unknown }[];
  competitors?: unknown;
  subreddits?: unknown;
  audience?: unknown;
  roles?: unknown;
}

const MAX_TERMS = 4;
const MAX_SUBREDDITS = 8;
const MAX_AUDIENCE = 3;

/**
 * Kinds of company news headlines name ("fintech startup raises…", "restaurant group opens…"),
 * looked for in the ideal customer when the AI gave none. Longest first, so "health tech" wins
 * over "health".
 */
const SECTORS = [
  'real estate', 'health tech', 'law firm', 'e-commerce', 'ecommerce', 'fintech', 'edtech', 'healthtech', 'proptech',
  'insurtech', 'biotech', 'saas', 'startup', 'nonprofit', 'restaurant', 'hospitality', 'retail', 'logistics',
  'manufacturing', 'construction', 'dental', 'clinic', 'fitness', 'beauty', 'fashion', 'marketplace', 'crypto',
  'gaming', 'b2b',
];
const MAX_ROLES = 4;
/** A job title ends in one of these: "product designer", "web developer", "account executive". */
const ROLE_NOUN = /\b(?:designers?|developers?|engineers?|writers?|copywriters?|editors?|marketers?|strategists?|consultants?|illustrators?|animators?|photographers?|videographers?|accountants?|bookkeepers?|analysts?|architects?|assistants?|specialists?|coach(?:es)?|translators?|producers?|artists?|executives?|representatives?|reps?|managers?)$/;
/** Words that describe how someone works, not the job: dropped from a role. */
const ROLE_NOISE = /\b(?:freelance|freelancer|remote|contract|contractor|part[- ]time|full[- ]time|senior|junior|lead|expert|experienced|affordable|professional|good|best|a|an|the)\b/g;

/** Where buyers of each kind of business ask for things, when nothing better is known. */
const DEFAULT_SUBREDDITS: Record<Persona, string[]> = {
  freelancer: ['forhire', 'freelance_forhire', 'startups', 'SaaS', 'Entrepreneur', 'smallbusiness', 'slavelabour'],
  agency: ['smallbusiness', 'startups', 'Entrepreneur', 'forhire', 'ecommerce', 'SaaS'],
  saas: ['sales', 'SaaS', 'startups', 'smallbusiness', 'Entrepreneur', 'productivity'],
};

/**
 * Communities where clients post paid gigs with a "[Hiring]" tag. Service businesses read their
 * newest posts every scan, whatever words the post uses.
 */
export const GIG_BOARDS = ['forhire', 'freelance_forhire', 'slavelabour', 'DesignJobs', 'HireaWriter', 'gameDevClassifieds'];
const DEFAULT_GIG_BOARDS = ['forhire', 'freelance_forhire', 'slavelabour'];

/** The gig boards a workspace reads: the general ones, plus any trade board its plan picked. */
export function gigBoardsFor(persona: Persona, subreddits: readonly string[]): string[] {
  if (persona === 'saas') return [];
  const lower = new Set(subreddits.map((s) => s.toLowerCase()));
  const trade = GIG_BOARDS.filter((b) => lower.has(b.toLowerCase()));
  return [...new Set([...DEFAULT_GIG_BOARDS, ...trade])].slice(0, 6);
}

/**
 * Communities where almost every post sells, job-hunts or mirrors job boards. Never searched.
 * Gig boards with "[Hiring]" posts (forhire, freelance_forhire, DesignJobs) are allowed: the
 * Reddit search drops "[For Hire]" titles.
 */
export const SELLER_SUBREDDITS = [
  'jobboardsearch', 'hireaprogrammer', 'cofounderhunt', 'cofoundermatch', 'cofounder', 'StartupNinjas',
  'HungryArtists', 'artcommissions', 'commissions', 'remotejs',
];

export function planKey(input: PlanInput): string {
  const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();
  const payload = JSON.stringify([
    PLAN_VERSION,
    input.persona,
    norm(input.productName),
    norm(input.offerSummary),
    norm(input.idealCustomer),
    [...(input.painPoints ?? [])].map(norm),
    [...(input.competitors ?? [])].map(norm).sort(),
    [...input.keywords].map(norm).sort(),
  ]);
  return createHash('sha256').update(payload).digest('hex').slice(0, 32);
}

/** "Fireflies.ai" → "Fireflies". Keeps the name as written otherwise. */
export function spokenName(name: string): string {
  return name
    .trim()
    .replace(/\.(?:ai|io|com|app|co|so|dev|xyz|net|org|me|tv)$/i, '')
    .replace(/\s+/g, ' ');
}

/** A term is 1–3 plain words, without asking words: "ux designer", "AI note taker", "Otter". */
export function cleanTerm(term: unknown): string | null {
  if (typeof term !== 'string') return null;
  const t = term
    .replace(/["“”()[\]{}<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (t.length < 2 || t.length > 40) return null;
  const words = t.split(' ');
  if (words.length > 3) return null;
  // The term must say what is wanted, not only how it's asked for.
  if (parseKeyword(t).subjectStems.length === 0) return null;
  if (keywordTokens(t).length === 0) return null;
  // Ordinary words in lower case; acronyms ("UX", "AI", "CRM") as written.
  return words.map((w) => (/^[A-Z][a-z]/.test(w) ? w.toLowerCase() : w)).join(' ');
}

function cleanSubreddit(s: unknown): string | null {
  if (typeof s !== 'string') return null;
  const name = s.trim().replace(/^\/?r\//i, '');
  if (!/^[A-Za-z0-9_]{2,21}$/.test(name)) return null;
  if (SELLER_SUBREDDITS.some((x) => x.toLowerCase() === name.toLowerCase())) return null;
  return name;
}

function uniq(list: (string | null)[], max: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    if (!item) continue;
    const k = normalize(item);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(item);
    if (out.length >= max) break;
  }
  return out;
}

/** The keyword's own subject, when it is short enough to search for: "brand identity". */
function coreTerm(keyword: string): string | null {
  const { subject } = parseKeyword(keyword);
  if (subject.length === 0) return null;
  return cleanTerm(subject.slice(-3).join(' ').replace(/\.(?:ai|io|com|app|co)$/i, ''));
}

/** A competitor as the workspace wrote it, trimmed: "Fireflies.ai" stays "Fireflies.ai". */
function cleanCompetitor(c: unknown): string | null {
  if (typeof c !== 'string') return null;
  const name = c.trim().replace(/\s+/g, ' ');
  return name.length >= 2 && name.length <= 40 && cleanTerm(spokenName(name)) ? name : null;
}

/** Terms that are really a competitor ("otter", "like fireflies", "gong alternative"). */
function isCompetitorTerm(term: string, competitors: readonly string[]): boolean {
  const t = normalize(term);
  if (/^(?:like|alternative|alternatives|replacement)\b|\b(?:alternative|alternatives|replacement|replacements)$/.test(t)) return true;
  return competitors.some((c) => {
    const name = normalize(spokenName(c));
    return name.length > 1 && (t === name || t.split(' ').includes(name));
  });
}

/** 1–3 plain words for a kind of company: "fintech", "SaaS company", "restaurant group". */
function cleanAudience(term: unknown): string | null {
  if (typeof term !== 'string') return null;
  const t = term.replace(/["“”()[\]{}<>:]/g, ' ').replace(/\s+/g, ' ').trim();
  if (t.length < 2 || t.length > 30 || t.split(' ').length > 3) return null;
  return t;
}

/** Sectors the ideal customer or offer names, for company news. Startups when none are named. */
export function rulesAudience(input: Pick<PlanInput, 'idealCustomer' | 'offerSummary'>): string[] {
  const text = ` ${`${input.idealCustomer ?? ''} ${input.offerSummary ?? ''}`.toLowerCase().replace(/[^a-z0-9-]+/g, ' ')} `;
  const found: string[] = [];
  for (const s of SECTORS) {
    if (found.length >= MAX_AUDIENCE) break;
    const forms = [s, `${s}s`, s.replace('-', ' ')];
    if (forms.some((f) => text.includes(` ${f} `)) && !found.some((f) => f.includes(s) || s.includes(f))) found.push(s);
  }
  return found.length ? found : ['startup'];
}

/** A plain job title: "product designer", not "Senior Freelance Product Designer (Remote)". */
function cleanRole(term: unknown): string | null {
  if (typeof term !== 'string') return null;
  const t = normalize(term.replace(/\(.*?\)/g, ' ')).replace(ROLE_NOISE, ' ').replace(/\s+/g, ' ').trim();
  if (t.length < 3 || t.length > 40 || t.split(' ').length > 4) return null;
  return t;
}

/**
 * Roles from the keywords' terms that are job titles ("website developer"); none for software.
 * Taken in turn across keywords (each keyword's first title, then each one's second), so a
 * business with several lines of work gets a title for each rather than four for the first.
 */
export function rulesRoles(input: Pick<PlanInput, 'persona'>, topics: readonly { terms: readonly string[] }[]): string[] {
  if (input.persona === 'saas') return [];
  const perTopic = topics.map((t) => t.terms.map(cleanRole).filter((r): r is string => !!r && ROLE_NOUN.test(r) && !/\bmanagers?$/.test(r)));
  const depth = Math.max(0, ...perTopic.map((r) => r.length));
  const inTurn = Array.from({ length: depth }, (_, i) => perTopic.map((r) => r[i] ?? null)).flat();
  return uniq(inTurn, MAX_ROLES);
}

/** The plan's roles, or ones from the rules for plans made before plans had them. */
export function planRoles(plan: Pick<SearchPlan, 'roles' | 'topics'>, input: Pick<PlanInput, 'persona'>): string[] {
  return plan.roles?.length ? plan.roles : rulesRoles(input, plan.topics);
}

/** The plan's audience, or one from the rules for plans made before plans had one. */
export function planAudience(plan: Pick<SearchPlan, 'audience'>, input: Pick<PlanInput, 'idealCustomer' | 'offerSummary'>): string[] {
  return plan.audience?.length ? plan.audience : rulesAudience(input);
}

/** A plan made without AI: each keyword's subject, competitor names, and stock communities. */
export function rulesPlan(input: PlanInput, now = new Date()): SearchPlan {
  // Buyers of a service don't name rival agencies or freelancers, so only software has competitors.
  const competitors = input.persona === 'saas' ? uniq((input.competitors ?? []).map(cleanCompetitor), 8) : [];
  const plan: SearchPlan = {
    v: PLAN_VERSION,
    key: planKey(input),
    source: 'rules',
    builtAt: now.toISOString(),
    topics: input.keywords.map((keyword) => {
      const core = coreTerm(keyword);
      return { keyword, terms: core && !isCompetitorTerm(core, competitors) ? [core] : [] };
    }),
    competitors,
    subreddits: DEFAULT_SUBREDDITS[input.persona],
    audience: rulesAudience(input),
  };
  return { ...plan, roles: rulesRoles(input, plan.topics) };
}

/** Cleans what the AI returned and fills any gaps from the rules plan. */
export function finishPlan(raw: RawPlan | null | undefined, input: PlanInput, now = new Date()): SearchPlan {
  const rules = rulesPlan(input, now);
  if (!raw) return rules;
  const byKeyword = new Map<string, unknown>();
  for (const t of raw.topics ?? []) if (typeof t?.keyword === 'string') byKeyword.set(normalize(t.keyword), t.terms);
  const aiCompetitors = input.persona === 'saas' && Array.isArray(raw.competitors) ? raw.competitors : [];
  const competitors = uniq([...rules.competitors, ...aiCompetitors.map(cleanCompetitor)], 8);
  const topics = rules.topics.map((rt) => {
    const terms = byKeyword.get(normalize(rt.keyword));
    const aiTerms = Array.isArray(terms) ? terms.map(cleanTerm).filter((t) => t && !isCompetitorTerm(t, competitors)) : [];
    // AI terms first: they are how buyers phrase it. The keyword's own subject stays as a backstop.
    return { keyword: rt.keyword, terms: uniq([...aiTerms, ...rt.terms], MAX_TERMS + 1) };
  });
  const subs = Array.isArray(raw.subreddits) ? raw.subreddits.map(cleanSubreddit) : [];
  const subreddits = uniq([...subs, ...rules.subreddits], MAX_SUBREDDITS);
  const usedAi = topics.some((t, i) => t.terms.length > rules.topics[i].terms.length) || subs.some(Boolean);
  const aiAudience = Array.isArray(raw.audience) ? uniq(raw.audience.map(cleanAudience), MAX_AUDIENCE) : [];
  const audience = aiAudience.length ? aiAudience : rules.audience;
  const aiRoles = Array.isArray(raw.roles) ? uniq(raw.roles.map(cleanRole), MAX_ROLES) : [];
  const roles = aiRoles.length ? aiRoles : rulesRoles(input, topics);
  return { v: PLAN_VERSION, key: rules.key, source: usedAi ? 'ai' : 'rules', builtAt: rules.builtAt, topics, competitors, subreddits, audience, roles };
}

/**
 * A stored plan, if it is still valid for these inputs. A rules plan is replaced once the AI is
 * available, since the AI's terms find far more.
 */
export function storedPlan(value: unknown, input: PlanInput, aiAvailable = false): SearchPlan | null {
  if (!value || typeof value !== 'object') return null;
  const p = value as Partial<SearchPlan>;
  if (p.v !== PLAN_VERSION || p.key !== planKey(input) || typeof p.builtAt !== 'string') return null;
  if (aiAvailable && p.source === 'rules') return null;
  if (!Array.isArray(p.topics) || !Array.isArray(p.competitors) || !Array.isArray(p.subreddits)) return null;
  return p as SearchPlan;
}

/** All the terms of a plan, for platforms that search across keywords. */
export function allTerms(plan: SearchPlan): string[] {
  return uniq(plan.topics.flatMap((t) => [...t.terms]), 40);
}
