import 'server-only';
import { ActionError } from '@/lib/actions/guard';
import { createAdminClient } from '@/lib/supabase/admin';

/**
 * Short-term limits on actions that cost money (AI calls, fetching websites), send email or
 * start work, on top of the monthly plan limits. Counted in the database, so they hold across
 * serverless instances.
 */
export const LIMITS = {
  analyze: { max: 10, window: '1 hour', message: 'You have analysed a lot of websites this hour. Try again later, or describe your offer manually.' },
  suggest: { max: 20, window: '1 hour', message: 'Keyword suggestions are paused for a bit. Try again later, or add keywords yourself.' },
  draftBurst: { max: 15, window: '1 minute', message: 'That is a lot of drafts in a minute. Give it a moment and try again.' },
  draftHour: { max: 200, window: '1 hour', message: 'Drafting is paused for the rest of the hour.' },
  scan: { max: 1, window: '2 minutes', message: 'A scan just ran. Try again in a couple of minutes.' },
  testAlert: { max: 5, window: '10 minutes', message: 'Too many test alerts. Try again in a few minutes.' },
  invite: { max: 20, window: '1 hour', message: 'Too many invites this hour. Try again later.' },
  checkout: { max: 10, window: '1 hour', message: 'Too many checkout attempts. Try again later.' },
} as const;

export type LimitName = keyof typeof LIMITS;

/** Counts one use; throws a friendly ActionError once `subject` has used `name` too often. */
export async function rateLimit(name: LimitName, subject: string): Promise<void> {
  const { max, window, message } = LIMITS[name];
  const { data, error } = await createAdminClient().rpc('consume_rate', { p_key: `${name}:${subject}`, p_max: max, p_window: window });
  // Fail closed: if the limit can't be checked, the action doesn't run.
  if (error) {
    console.error('[rate-limit] check failed', name, error.message);
    throw new ActionError('Something went wrong. Please try again in a moment.');
  }
  if (data !== true) throw new ActionError(message);
}
