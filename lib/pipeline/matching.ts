// Keyword matching that is stricter than "the API returned it" (search APIs are fuzzy) but
// looser than exact-phrase (people don't type your keyword verbatim).
//
// A keyword has two parts: the words that ask ("need", "looking for", "recommend") and the
// words that say what for ("website developer"). Buyers vary the first part a lot, so a post
// matches when the *subject* words sit close together. Whether the post actually asks for
// something is checked separately, with a wider list of buyer phrases (see quality.ts).

const STOPWORDS = new Set([
  'a', 'an', 'the', 'for', 'to', 'of', 'in', 'on', 'and', 'or', 'with', 'my', 'our', 'your', 'is',
  'are', 'be', 'i', 'we', 'you', 'it', 'at', 'by', 'from', 'as', 'that', 'this', 'any', 'some',
]);

/** Words that say "I want this", not what is wanted. */
const INTENT_WORDS = new Set([
  'need', 'needs', 'needed', 'needing', 'looking', 'seeking', 'searching', 'recommend', 'recommended',
  'recommendation', 'recommendations', 'suggest', 'suggestion', 'suggestions', 'hire', 'hiring',
  'want', 'wanted', 'anyone', 'advice', 'find', 'require', 'required', 'request', 'alternative',
  'alternatives', 'help',
]);

/** Qualifiers buyers often leave out. Optional when matching. */
const FILLER = new Set([
  'business', 'businesses', 'company', 'companies', 'small', 'new', 'good', 'best', 'great',
  'professional', 'reliable', 'quality', 'top', 'affordable', 'cheap', 'local', 'someone',
  'somebody', 'experienced', 'skilled', 'expert', 'freelance', 'online', 'how', 'what', 'which',
  'quickly', 'fast', 'easily', 'easy', 'way', 'ways', 'can', 'who', 'also',
]);

/** Spelling variants that mean the same thing, mapped to one stem. */
const SYNONYMS: Record<string, string> = { web: 'website', dev: 'develop', devs: 'develop' };

/** Domain endings people drop when they name a product: "Otter.ai" is "Otter". */
const PRODUCT_DOMAIN = /([\p{L}\p{N}])\.(?:ai|io|com|app|co|so|dev|xyz|net|org|me|tv)(?![\p{L}\p{N}])/gu;

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(PRODUCT_DOMAIN, '$1')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\p{L}\p{N}'#+.\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The meaningful words of a keyword: lowercased, stopwords and one-letter words removed. */
export function keywordTokens(term: string): string[] {
  return normalize(term)
    .split(' ')
    .map((t) => t.replace(/^[.'-]+|[.'-]+$/g, ''))
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

/** A light stemmer: enough for developer/development/developers or brand/branding to meet. */
export function stem(word: string): string {
  let s = word.toLowerCase().replace(/'s$/, '');
  if (SYNONYMS[s]) return SYNONYMS[s];
  if (s.length <= 3) return s;
  if (s.endsWith('sses')) s = s.slice(0, -2);
  else if (s.endsWith('ss')) return s;
  else if (s.endsWith('ies') && s.length > 4) s = `${s.slice(0, -3)}y`;
  else {
    for (const suffix of ['ments', 'ment', 'ings', 'ing', 'ers', 'er', 'ed', 'es', 's']) {
      if (s.endsWith(suffix) && s.length - suffix.length >= 3) {
        s = s.slice(0, -suffix.length);
        break;
      }
    }
  }
  return SYNONYMS[s] ?? s;
}

export interface ParsedKeyword {
  /** The words that say what is wanted, as typed (for search queries). */
  subject: string[];
  /** The same words, stemmed (for matching). */
  subjectStems: string[];
  /** True when the keyword itself contains asking words ("need", "looking"...). */
  hasIntent: boolean;
}

export function parseKeyword(term: string): ParsedKeyword {
  const words = keywordTokens(term);
  const subject = words.filter((w) => !INTENT_WORDS.has(w) && !FILLER.has(w));
  // A keyword that is all qualifiers ("best freelance") keeps them, or it would match anything.
  const kept = subject.length ? subject : words.filter((w) => !INTENT_WORDS.has(w));
  return {
    subject: kept,
    subjectStems: [...new Set(kept.map(stem))],
    hasIntent: words.some((w) => INTENT_WORDS.has(w)),
  };
}

/** The words of a text, normalised and stemmed, in order. */
export function stemmedTokens(text: string): string[] {
  return normalize(text)
    .split(' ')
    .map((t) => t.replace(/^[.'#-]+|[.'-]+$/g, ''))
    .filter(Boolean)
    .map(stem);
}

/** True when every stem appears inside one window of `size` consecutive words. */
export function wordsNear(tokens: readonly string[], stems: readonly string[], size: number): boolean {
  if (stems.length === 0) return false;
  if (stems.length === 1) return tokens.includes(stems[0]);
  const want = new Set(stems);
  const last = new Map<string, number>();
  for (let i = 0; i < tokens.length; i++) {
    if (!want.has(tokens[i])) continue;
    last.set(tokens[i], i);
    if (last.size === want.size) {
      const first = Math.min(...last.values());
      if (i - first < size) return true;
    }
  }
  return false;
}

function containsWord(haystack: string, word: string): boolean {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, 'u').test(haystack);
}

/**
 * A keyword matches if its phrase appears, or if its subject words appear close together
 * (within a few words of each other). Words scattered across a long post don't count:
 * "need", "website" and "developer" in three different paragraphs is not a request.
 */
export function keywordMatches(text: string, keyword: string): boolean {
  const phrase = normalize(keyword);
  if (!phrase) return false;
  if (containsWord(normalize(text), phrase)) return true;
  const { subjectStems } = parseKeyword(keyword);
  if (subjectStems.length === 0) return false;
  return wordsNear(stemmedTokens(text), subjectStems, 4 + 4 * subjectStems.length);
}

/** Exclusions are phrase matches only, so "free" doesn't knock out "freelancer". */
export function isExcluded(text: string, excludes: readonly string[]): string | null {
  const hay = normalize(text);
  for (const ex of excludes) {
    const phrase = normalize(ex);
    if (phrase && containsWord(hay, phrase)) return ex;
  }
  return null;
}

export function normalizeCommunity(c: string): string {
  return c.trim().toLowerCase().replace(/^\/?r\//, '').replace(/^@/, '');
}

export function isCommunityExcluded(community: string | null, excluded: readonly string[]): boolean {
  if (!community || excluded.length === 0) return false;
  const c = normalizeCommunity(community);
  return excluded.some((e) => normalizeCommunity(e) === c);
}

export function matchedKeywords(text: string, includes: readonly string[]): string[] {
  return includes.filter((k) => keywordMatches(text, k));
}

/** A user keyword and the short phrases the search plan uses for it. */
export interface KeywordTerms {
  keyword: string;
  terms: readonly string[];
}

export interface TopicMatch {
  /** The user's keywords the post matched, directly or through one of their terms. */
  keywords: string[];
  /** Competitors the post names. */
  competitors: string[];
  /** Subject stems of everything that matched, for checking that the request is about it. */
  stems: string[];
}

/** Words that show a product name is meant as the product: "switching from Otter", "Gong pricing". */
const PRODUCT_CONTEXT = [
  'alternative', 'alternatives', 'replacement', 'subscription', 'app', 'tool', 'tools', 'software', 'platform',
  'notetaker', 'meeting', 'meetings', 'recording', 'transcript', 'transcription', 'ai', 'bot', 'zoom', 'crm',
  'integration', 'saas',
].map(stem);
/** Verbs that only show a product when they sit right next to the name. */
const NEXT_TO_NAME_BEFORE = new Set(
  ['from', 'using', 'use', 'used', 'tried', 'try', 'cancel', 'cancelled', 'ditch', 'ditched', 'replace', 'replacing', 'of', 'to', 'pay', 'paying', 'love', 'hate', 'vs', 'versus'].map(stem),
);
const NEXT_TO_NAME_AFTER = new Set(['vs', 'versus', 'alternative', 'alternatives', 'user', 'users', 'pricing', 'plan'].map(stem));

function nameStems(name: string): string[] {
  return [...new Set(stemmedTokens(name))];
}

/**
 * True when the text names the product: with its domain ("otter.ai"), or with a word about
 * products or the plan's subject within a few words of the name. "Otter" alone is usually the
 * animal; "Otter keeps missing names in my meetings" is the product.
 */
export function namesProduct(text: string, name: string, context: ReadonlySet<string>): boolean {
  const raw = text.toLowerCase();
  const bare = normalize(name);
  if (bare.length < 2) return false;
  if (/\.[a-z]{2,4}$/.test(name.trim().toLowerCase()) && raw.includes(name.trim().toLowerCase())) return true;
  const want = nameStems(name);
  const tokens = stemmedTokens(text);
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] !== want[0]) continue;
    if (want.some((w, k) => tokens[i + k] !== w)) continue;
    const before = tokens.slice(Math.max(0, i - 8), i);
    const after = tokens.slice(i + want.length, i + want.length + 8);
    if ([...before, ...after].some((t) => context.has(t) && !want.includes(t))) return true;
    if (NEXT_TO_NAME_BEFORE.has(before.at(-1) ?? '') && (before.at(-1) !== stem('to') || /^(?:switch|mov|migrat)/.test(before.at(-2) ?? ''))) return true;
    if (NEXT_TO_NAME_AFTER.has(after[0] ?? '')) return true;
    // "paying for Otter", "switched to Gong"
    if (before.at(-1) === stem('for') && /^pa(?:y|id)/.test(before.at(-2) ?? '')) return true;
  }
  return false;
}

/**
 * Matches a post against the search plan: a keyword counts if the keyword itself or any of its
 * short terms matches, and a competitor counts when the post names the product (see
 * namesProduct). A keyword that is only a competitor's name ("alternative to Otter.ai")
 * matches through that competitor.
 */
export function matchTopics(text: string, topics: readonly KeywordTerms[], competitors: readonly string[] = []): TopicMatch {
  const context = new Set<string>(PRODUCT_CONTEXT);
  for (const t of topics) for (const term of t.terms) for (const s of parseKeyword(term).subjectStems) context.add(s);
  const competitorStems = new Set(competitors.flatMap(nameStems));
  const named = competitors.filter((c) => namesProduct(text, c, context));
  const namedStems = new Set(named.flatMap(nameStems));

  const keywords: string[] = [];
  const stems = new Set<string>();
  for (const t of topics) {
    let hit = false;
    for (const phrase of [t.keyword, ...t.terms]) {
      const subject = parseKeyword(phrase).subjectStems;
      if (subject.length > 0 && subject.every((x) => competitorStems.has(x))) {
        // Only a product name: it counts when the post names that product.
        if (subject.every((x) => namedStems.has(x))) {
          hit = true;
          for (const x of subject) stems.add(x);
        }
        continue;
      }
      if (!keywordMatches(text, phrase)) continue;
      hit = true;
      for (const x of subject) stems.add(x);
    }
    if (hit) keywords.push(t.keyword);
  }
  for (const c of named) for (const x of nameStems(c)) stems.add(x);
  return { keywords, competitors: named.map((c) => c.replace(/\.(?:ai|io|com|app|co|so|dev|xyz|net|org|me|tv)$/i, '')), stems: [...stems] };
}

/** Role words almost every gig post has ("designer", "developer"): they say nothing on their own. */
const ROLE_STEMS = new Set(
  [
    'designer', 'design', 'developer', 'development', 'develop', 'dev', 'agency', 'studio', 'freelance', 'freelancer',
    'expert', 'specialist', 'consultant', 'service', 'company', 'professional', 'creator', 'remote', 'custom',
    'senior', 'junior', 'experienced', 'partner', 'team', 'someone', 'person', 'help',
  ].map(stem),
);

/**
 * Looser matching for the newest "[Hiring]" posts of gig communities: a keyword counts when the
 * post names the main word of one of its terms ("logo" for "logo designer", "website" for
 * "website developer"), however the request is worded. Role words alone ("designer") don't
 * count, since nearly every gig post has one.
 */
export function gigMatches(text: string, topics: readonly KeywordTerms[]): TopicMatch {
  const tokens = new Set(stemmedTokens(text));
  const keywords: string[] = [];
  const stems = new Set<string>();
  for (const t of topics) {
    let hit = false;
    for (const phrase of [t.keyword, ...t.terms]) {
      const subject = parseKeyword(phrase).subjectStems;
      const main = subject.filter((x) => !ROLE_STEMS.has(x));
      if (main.length === 0 || !main.some((x) => tokens.has(x))) continue;
      hit = true;
      for (const x of main) if (tokens.has(x)) stems.add(x);
    }
    if (hit) keywords.push(t.keyword);
  }
  return { keywords, competitors: [], stems: [...stems] };
}

/**
 * True when the author is one of the competitors themselves ("FirefliesAI", "gong_io", a
 * company page named "Avoma"): their posts announce features, they don't ask for anything.
 * The handle must start with the name, so a person called "PaulBGong" is not Gong.
 */
export function isCompetitorAccount(handle: string | null, name: string | null, competitors: readonly string[]): boolean {
  const h = (handle ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const n = normalize(name ?? '');
  return competitors.some((c) => {
    const bare = normalize(c).replace(/[^a-z0-9]/g, '');
    if (bare.length < 4) return false;
    return h.startsWith(bare) || n === normalize(c);
  });
}
