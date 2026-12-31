-- Automatic scans are a paid feature: Free workspaces scan when someone presses Scan now.
-- The scheduler claims only workspaces whose owner is on a paid plan (Pro, Agency, or a
-- cancelled plan that hasn't run out yet), so Free workspaces never queue ahead of them.

create or replace function public.claim_due_workspaces(p_limit int default 5)
returns setof public.workspaces language plpgsql security definer set search_path = '' as $$
begin
  return query
  update public.workspaces w
  set scan_lock_until = now() + interval '10 minutes'
  where w.id in (
    select w2.id from public.workspaces w2
    join public.profiles pr on pr.id = w2.owner_id
    where (w2.next_scan_at is null or w2.next_scan_at <= now())
      and (w2.scan_lock_until is null or w2.scan_lock_until < now())
      and public.effective_plan(pr) <> 'free'::public.plan_tier
      and exists (select 1 from public.keywords k where k.workspace_id = w2.id and k.kind = 'include')
    order by w2.next_scan_at nulls first
    limit p_limit
    for update of w2 skip locked
  )
  returning w.*;
end $$;

revoke execute on function public.claim_due_workspaces(int) from public, anon, authenticated;
grant execute on function public.claim_due_workspaces(int) to service_role;
