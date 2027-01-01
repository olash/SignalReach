import type { SupabaseClient, User } from '@supabase/supabase-js';

/** The user turned on an authenticator app. */
export function hasVerifiedFactor(user: Pick<User, 'factors'>): boolean {
  return (user.factors ?? []).some((f) => f.status === 'verified');
}

/**
 * True when the user turned on an authenticator and this session hasn't passed that step yet.
 * Reads the session's verified claims, so only call it after getUser().
 */
export async function secondStepPending(supabase: SupabaseClient, user: Pick<User, 'factors'>): Promise<boolean> {
  if (!hasVerifiedFactor(user)) return false;
  const { data } = await supabase.auth.getClaims();
  return data?.claims?.aal !== 'aal2';
}
