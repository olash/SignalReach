import type { Intent, Tone } from '@/lib/ai/types';
import type { Platform } from '@/lib/platforms';

/** Scores this far under the inbox threshold are shown under Maybe. */
export const MAYBE_BAND = 15;

export type SignalStatus = 'new' | 'saved' | 'replied' | 'conversation' | 'won' | 'lost' | 'archived';
export type InboxView = 'new' | 'maybe' | 'saved' | 'replied' | 'all' | 'archived';

export interface InboxSignal {
  id: string;
  platform: Platform;
  url: string | null;
  title: string | null;
  content: string;
  author_handle: string | null;
  author_name: string | null;
  author_url: string | null;
  community: string | null;
  posted_at: string | null;
  created_at: string;
  engagement: { likes?: number; replies?: number; reposts?: number; score?: number };
  matched_keywords: string[];
  score: number | null;
  intent: Intent | null;
  score_reason: string | null;
  status: SignalStatus;
  notes: string | null;
  replied_at: string | null;
  /** Other communities the same post was seen in. */
  also_in: string[];
  /** What the AI pulled out of the post. */
  details: { budget?: string | null; deadline?: string | null; location?: string | null };
}

export interface Draft {
  id: string;
  content: string;
  tone: string | null;
  instructions: string | null;
  created_at: string;
}

export interface ScanRunInfo {
  id: string;
  status: 'queued' | 'running' | 'succeeded' | 'partial' | 'failed';
  inserted: number;
  created_at: string;
  finished_at: string | null;
}

/** What the latest finished scan read and where its leads came from. */
export interface ScanReport {
  id: string;
  finishedAt: string;
  /** The workspace's first scan, which looks back furthest. */
  first: boolean;
  fetched: number;
  filtered: Record<string, number>;
  byPlatform: Partial<Record<Platform, { fetched: number; filtered: Record<string, number>; scored: number; inserted: number }>>;
  leads: number;
  maybes: number;
  unscored: number;
}

export interface InboxWorkspace {
  id: string;
  name: string;
  minScore: number;
  /** Lowest score shown under Maybe. */
  maybeFloor: number;
  replyTone: Tone;
  nextScanAt: string | null;
  lastScanAt: string | null;
}

export const VIEW_STATUSES: Record<InboxView, SignalStatus[]> = {
  new: ['new'],
  maybe: ['new'],
  saved: ['saved'],
  replied: ['replied', 'conversation', 'won', 'lost'],
  all: ['new', 'saved', 'replied', 'conversation', 'won', 'lost'],
  archived: ['archived'],
};
