import { createHash } from 'node:crypto';
import { normalize } from './matching';

/** Text this long is unique enough to merge across authors (a cross-posted ad with two handles). */
const LONG_TEXT = 80;

function plain(text: string): string {
  return normalize(text.replace(/https?:\/\/\S+|www\.\S+/gi, ' ').replace(/(^|\s)[#@][\p{L}\p{N}_.-]+/gu, ' '))
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 400);
}

function hash(base: string): string {
  return createHash('sha256').update(base).digest('hex').slice(0, 32);
}

/**
 * Keys for "the same post", from its text without links, hashtags, mentions, emoji and spacing.
 * The first key is the one stored; a post matching another on any key is the same post.
 * - Posts with a title (Reddit, HN) are keyed by author and title, since a cross-post keeps its
 *   title but often loses its body, and also by body, since a repost may get a new title.
 * - Long text is keyed on its own, so one ad posted from several accounts, or again the next
 *   day, is stored once.
 * - Short text ("need a logo, anyone?") is keyed with its author, so two people asking the same
 *   short question stay two leads.
 */
export function contentKeys(p: { title: string | null; content: string; authorHandle: string | null }): string[] {
  const author = (p.authorHandle ?? '').toLowerCase();
  const title = plain(p.title ?? '');
  const text = plain(p.content);
  const body = text.length >= LONG_TEXT ? text : text ? `${author}|${text}` : '';
  const keys: string[] = [];
  if (title.length >= 12) keys.push(hash(`${author}|t|${title}`));
  // A body that only repeats the title says nothing more.
  if (body && text !== title) keys.push(hash(body));
  return keys.length ? keys : [hash(`${author}|${title}`)];
}

/** The stored key: see contentKeys. */
export function contentKey(p: { title: string | null; content: string; authorHandle: string | null }): string {
  return contentKeys(p)[0];
}
