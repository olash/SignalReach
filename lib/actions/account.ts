'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, currentUser, run } from './guard';

export async function updateProfileName(fullName: string) {
  return run(async () => {
    const name = fullName.trim();
    if (!name || name.length > 120) throw new ActionError('Enter a name up to 120 characters.');
    const { user } = await currentUser();
    // Browsers can't write to the database; the server writes the signed-in user's own row.
    const { error } = await createAdminClient().from('profiles').update({ full_name: name }).eq('id', user.id);
    if (error) throw error;
    revalidatePath('/app', 'layout');
    return null;
  });
}

export async function signOut() {
  const { supabase } = await currentUser().catch(() => ({ supabase: null }));
  await supabase?.auth.signOut();
  redirect('/login');
}

export async function deleteAccount(confirmEmail: string) {
  const result = await run(async () => {
    const { supabase, user } = await currentUser();
    if (confirmEmail.trim().toLowerCase() !== (user.email ?? '').toLowerCase()) throw new ActionError('Type your email exactly to confirm.');
    const db = createAdminClient();
    const { data: profile } = await db.from('profiles').select('plan, plan_status').eq('id', user.id).single();
    if (profile && profile.plan !== 'free' && ['active', 'on_trial', 'past_due'].includes(profile.plan_status)) {
      throw new ActionError('Cancel your subscription in Billing before deleting your account.');
    }
    await supabase.auth.signOut();
    const { error } = await db.auth.admin.deleteUser(user.id);
    if (error) throw error;
    return null;
  });
  if (result.ok) redirect('/?deleted=1');
  return result;
}
