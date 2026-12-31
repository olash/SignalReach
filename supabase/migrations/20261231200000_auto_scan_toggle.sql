-- Automatic scans per workspace:
--   Free:          every 3 days, always (scanIntervalMinutes in lib/plans.ts).
--   Pro / Agency:  daily, only when the workspace's "Scan automatically" setting is on (off by default).

alter table public.workspaces add column auto_scan boolean not null default false;
grant update (auto_scan) on public.workspaces to authenticated;

-- Free workspaces move from daily to every 3 days: their next automatic scan is 3 days after the last one.
update public.workspaces w
set next_scan_at = coalesce(w.last_scan_at, now()) + interval '3 days'
from public.profiles pr
where pr.id = w.owner_id and public.effective_plan(pr) = 'free'::public.plan_tier;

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
      and (public.effective_plan(pr) = 'free'::public.plan_tier or w2.auto_scan)
      and exists (select 1 from public.keywords k where k.workspace_id = w2.id and k.kind = 'include')
    order by w2.next_scan_at nulls first
    limit p_limit
    for update of w2 skip locked
  )
  returning w.*;
end $$;

revoke execute on function public.claim_due_workspaces(int) from public, anon, authenticated;
grant execute on function public.claim_due_workspaces(int) to service_role;
