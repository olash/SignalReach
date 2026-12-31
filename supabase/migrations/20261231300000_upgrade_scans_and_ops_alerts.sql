-- 1. Upgrading keeps automatic scans going.
-- Free workspaces scan every 3 days; paid ones scan daily only when their "Scan automatically"
-- setting is on (off by default). So when an owner moves from Free to a paid plan, switch it on for
-- their workspaces, and let the daily schedule start from the last scan. Moving between paid plans
-- leaves the setting alone, and workspaces created while on a paid plan still start off.

create or replace function private.keep_scans_on_upgrade()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public.effective_plan(old) = 'free'::public.plan_tier
     and public.effective_plan(new) <> 'free'::public.plan_tier then
    update public.workspaces w
    set auto_scan = true,
        next_scan_at = least(coalesce(w.next_scan_at, now()), coalesce(w.last_scan_at, now()) + interval '1 day')
    where w.owner_id = new.id;
  end if;
  return null;
end $$;

revoke execute on function private.keep_scans_on_upgrade() from public, anon, authenticated;

create trigger profiles_keep_scans_on_upgrade
  after update of plan, plan_status, plan_ends_at on public.profiles
  for each row execute function private.keep_scans_on_upgrade();

-- 2. Operator emails (a provider running low or out) are sent at most once per key per period.
create table private.ops_alerts (
  key text primary key,
  sent_at timestamptz not null default now()
);
revoke all on private.ops_alerts from public, anon, authenticated;

-- True when the alert `p_key` hasn't been sent within `p_every` (and marks it sent now).
create or replace function public.claim_ops_alert(p_key text, p_every interval)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  claimed boolean;
begin
  insert into private.ops_alerts as a (key, sent_at) values (p_key, now())
  on conflict (key) do update set sent_at = now() where a.sent_at < now() - p_every
  returning true into claimed;
  return coalesce(claimed, false);
end $$;

revoke execute on function public.claim_ops_alert(text, interval) from public, anon, authenticated;
grant execute on function public.claim_ops_alert(text, interval) to service_role;

-- Forget alert `p_key`, so it can be sent again (used when the email itself failed to send).
create or replace function public.release_ops_alert(p_key text)
returns void language sql security definer set search_path = '' as $$
  delete from private.ops_alerts where key = p_key;
$$;

revoke execute on function public.release_ops_alert(text) from public, anon, authenticated;
grant execute on function public.release_ops_alert(text) to service_role;
