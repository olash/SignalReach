import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import type { Database } from '@/lib/supabase/database.types';

export function adminClient() {
  return createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Creates a confirmed user and returns a client signed in as them. */
export async function createUser(name = 'Test User'): Promise<{ id: string; email: string; client: SupabaseClient<Database> }> {
  const admin = adminClient();
  const email = `test-${randomUUID().slice(0, 8)}@example.com`;
  const password = 'correct-horse-battery-staple';
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: name } });
  if (error || !data.user) throw error ?? new Error('createUser failed');
  const client = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error: signInErr } = await client.auth.signInWithPassword({ email, password });
  if (signInErr) throw signInErr;
  return { id: data.user.id, email, client };
}

export async function createWorkspace(ownerId: string, overrides: Partial<Database['public']['Tables']['workspaces']['Insert']> = {}) {
  const { data, error } = await adminClient()
    .from('workspaces')
    .insert({ owner_id: ownerId, name: 'Acme', persona: 'saas', platforms: ['reddit', 'hackernews', 'twitter'], ...overrides })
    .select('*')
    .single();
  if (error || !data) throw error ?? new Error('createWorkspace failed');
  return data;
}
