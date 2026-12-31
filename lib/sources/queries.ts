// The phrases each platform's search is built from. Buyers name what they want after a few
// set openings ("looking for a", "need a"), so searching for those exact phrases finds requests
// instead of every post that mentions the subject.

import type { Persona } from '@/lib/ai/types';
import { parseKeyword } from '@/lib/pipeline/matching';
import type { SearchParams } from './types';

/** How people ask for a person or service. */
const SERVICE_ASKS = ['looking for a', 'need a', 'hiring a', 'recommend a'];
/** How people ask for a product. */
const PRODUCT_ASKS = ['recommend a', 'looking for a', 'need a', 'suggestions for a'];

/** Leading acronyms said with a consonant sound ("a UX designer"). */
const SAID_WITH_Y_OR_CONSONANT = /^(?:ux|ui|uk|us|url|usb|eu|one)\b/i;

/** "need a" + "ai note taker" → "need an ai note taker". */
export function withArticle(ask: string, term: string): string {
  if (!/\ba$/.test(ask)) return `${ask} ${term}`;
  const an = /^[aeiou]/i.test(term) && !SAID_WITH_Y_OR_CONSONANT.test(term);
  return `${an ? `${ask}n` : ask} ${term}`;
}

export function asksFor(persona: Persona | undefined): string[] {
  return persona === 'saas' ? PRODUCT_ASKS : SERVICE_ASKS;
}

/** "looking for a ux designer", "need a ux designer"... */
export function askPhrases(term: string, persona: Persona | undefined): string[] {
  return asksFor(persona).map((a) => withArticle(a, term));
}

/** "alternative to Otter", "Otter alternative", "switching from Otter", "replace Otter". */
export function competitorPhrases(name: string): string[] {
  return [`alternative to ${name}`, `${name} alternative`, `switching from ${name}`, `replace ${name}`];
}

/** The terms to search for: the plan's, or the keyword's own subject when there is no plan. */
export function searchTerms(p: Pick<SearchParams, 'query' | 'terms'>): string[] {
  if (p.terms?.length) return [...p.terms];
  const { subject } = parseKeyword(p.query);
  return subject.length ? [subject.join(' ')] : [p.query.trim()];
}

/** True for a term that is one word: searched as a word, not a phrase. */
export function isSingleWord(term: string): boolean {
  return !/\s/.test(term.trim());
}

/** Joins items with " OR " while the result stays under `max` characters. */
export function joinWithin(items: readonly string[], max: number, sep = ' OR '): string {
  let out = '';
  for (const item of items) {
    const next = out ? `${out}${sep}${item}` : item;
    if (next.length > max) break;
    out = next;
  }
  return out;
}

export function quote(s: string): string {
  return `"${s.replace(/"/g, '')}"`;
}

/**
 * The exact phrases a buyer would open with for this keyword, best first: competitor phrases,
 * then every term's first opening before any term's second.
 */
export function requestPhrases(p: Pick<SearchParams, 'query' | 'terms' | 'competitors' | 'persona'>, maxTerms = 4): string[] {
  const out: string[] = [];
  for (const c of p.competitors ?? []) out.push(...competitorPhrases(bareName(c)).slice(0, 2));
  const asks = searchTerms(p)
    .slice(0, maxTerms)
    .map((t) => askPhrases(t, p.persona));
  for (let i = 0; i < 4; i++) for (const list of asks) if (list[i]) out.push(list[i]);
  return out;
}

/** What people write when they choose or switch software. */
export const PRODUCT_INTENTS = [
  'recommend', 'recommendations', 'alternative', 'alternatives', '"anyone use"', '"anyone using"', '"what do you use"',
  '"looking for"', 'switching', '"switched from"', '"any good"', 'suggestions', '"instead of"',
];

/** True for a product name written with its domain ("Otter.ai"). */
export function hasDomain(name: string): boolean {
  return /\.[a-z]{2,4}$/i.test(name.trim());
}

/** "Otter.ai" → "Otter". */
export function bareName(name: string): string {
  return name.trim().replace(/\.[a-z]{2,4}$/i, '');
}

/**
 * How software is named in a search: category phrases ("ai notetaker"), competitors written
 * with their domain ("otter.ai"), and bare names only next to a category word
 * (granola (notes OR meeting)), since many product names are ordinary words.
 */
export function productSubjects(p: Pick<SearchParams, 'query' | 'terms' | 'competitors'>): string[] {
  const terms = searchTerms(p).slice(0, 4);
  const words = [...new Set(terms.flatMap((t) => t.toLowerCase().split(/\s+/)).filter((w) => w.length > 3))].slice(0, 4);
  const out = terms.map((t) => (isSingleWord(t) ? t : quote(t)));
  for (const c of p.competitors ?? []) {
    if (hasDomain(c)) out.push(quote(c.toLowerCase()));
    else if (words.length) out.push(`(${quote(c)} (${words.join(' OR ')}))`);
    else out.push(quote(c));
  }
  return out;
}
