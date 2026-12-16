import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { env } from '@/lib/env';
import type { Database } from './database.types';

export type AdminClient = ReturnType<typeof createAdminClient>;

/**
 * Service-role client. Bypasses RLS — only use it in server code AFTER checking that the
 * current user is allowed to do the thing (see lib/auth.ts).
 */
export function createAdminClient() {
  return createClient<Database>(env.supabaseUrl(), env.supabaseSecretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
