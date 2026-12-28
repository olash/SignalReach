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
  'somebody', 'experienced', 'skilled', 'expert', 'freelance', 'online',
]);

/** Spelling variants that mean the same thing, mapped to one stem. */
const SYNONYMS: Record<string, string> = { web: 'website', dev: 'develop', devs: 'develop' };

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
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
