-- Monthly allowance of paid searches (one keyword on Reddit, X or LinkedIn = one search = one
-- ScrapeCreators credit), counted per account owner like drafts and manual scans.

alter table public.usage_counters add column searches integer not null default 0;

-- Takes up to p_want searches from this month's allowance and returns how many it granted
-- (0 when the allowance is used up). The row lock keeps parallel scans from overspending.
create or replace function public.reserve_searches(p_user uuid, p_want int, p_limit int)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_period date := date_trunc('month', now())::date;
  v_used int;
  v_granted int;
begin
  if p_want <= 0 then
    return 0;
  end if;
  insert into public.usage_counters (user_id, period) values (p_user, v_period)
  on conflict do nothing;
  select searches into v_used from public.usage_counters
  where user_id = p_user and period = v_period for update;
  v_granted := least(p_want, greatest(p_limit - v_used, 0));
  update public.usage_counters set searches = searches + v_granted
  where user_id = p_user and period = v_period;
  return v_granted;
end $$;

-- Gives back searches that were reserved but failed before reaching the provider.
create or replace function public.release_searches(p_user uuid, p_count int)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.usage_counters set searches = greatest(searches - greatest(p_count, 0), 0)
  where user_id = p_user and period = date_trunc('month', now())::date;
end $$;

revoke execute on function public.reserve_searches(uuid, int, int) from public, anon, authenticated;
revoke execute on function public.release_searches(uuid, int) from public, anon, authenticated;
grant execute on function public.reserve_searches(uuid, int, int) to service_role;
grant execute on function public.release_searches(uuid, int) to service_role;
