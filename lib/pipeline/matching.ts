// Keyword matching that is stricter than "the API returned it" (search APIs are fuzzy) but
// looser than exact-phrase (people don't type your keyword verbatim).

const STOPWORDS = new Set([
  'a', 'an', 'the', 'for', 'to', 'of', 'in', 'on', 'and', 'or', 'with', 'my', 'our', 'your', 'is',
  'are', 'be', 'i', 'we', 'you', 'it', 'at', 'by', 'from', 'as', 'that', 'this', 'any', 'some',
]);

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

function containsWord(haystack: string, word: string): boolean {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, 'u').test(haystack);
}

/** A keyword matches if the phrase appears, or every meaningful word in it appears. */
export function keywordMatches(text: string, keyword: string): boolean {
  const hay = normalize(text);
  const phrase = normalize(keyword);
  if (!phrase) return false;
  if (containsWord(hay, phrase)) return true;
  const words = keywordTokens(keyword);
  if (words.length === 0) return false;
  return words.every((w) => containsWord(hay, w));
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
