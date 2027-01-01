-- Security hardening and credit savings. Additive: safe to apply before the code that uses it.
-- (Browser write grants are removed separately, in 20270101000100, once the new code is live.)

-- ─── 1. The database enforces the app's own limits ─────────────────────────
create or replace function private.longest(a text[])
returns int language sql immutable set search_path = '' as $$
  select coalesce(max(char_length(x)), 0) from unnest(a) as x;
$$;
revoke execute on function private.longest(text[]) from public, anon, authenticated;
-- Check constraints run as whoever writes: the service role (server code) and the owner.
grant execute on function private.longest(text[]) to service_role;

alter table public.workspaces
  drop constraint if exists workspaces_slack_webhook_url_check,
  -- Alerts go to Slack or Discord webhooks only: nowhere else receives a POST from our servers.
  add constraint workspaces_slack_webhook_url_check check (
    slack_webhook_url is null or (
      char_length(slack_webhook_url) <= 500
      and slack_webhook_url ~ '^https://(hooks\.slack\.com|(discord|discordapp)\.com/api/webhooks)/'
    )),
  add constraint workspaces_website_url_length check (char_length(website_url) <= 300),
  add constraint workspaces_reply_tone_length check (char_length(reply_tone) <= 40),
  add constraint workspaces_pain_points_size check (cardinality(pain_points) <= 8 and private.longest(pain_points) <= 200),
  add constraint workspaces_competitors_size check (cardinality(competitors) <= 8 and private.longest(competitors) <= 80),
  add constraint workspaces_excluded_size check (cardinality(excluded_communities) <= 50 and private.longest(excluded_communities) <= 80);

-- ─── 2. Rate limits ─────────────────────────────────────────────────────────
-- Fixed windows per key ("analyze:<user id>"). Used by server actions that cost money (AI calls,
-- fetching a website) or start work (scans), on top of the monthly plan limits.
create table private.rate_limits (
  key text primary key,
  window_start timestamptz not null,
  hits integer not null
);
revoke all on private.rate_limits from public, anon, authenticated;

-- Counts one use of `p_key`; true while it has been used at most `p_max` times in `p_window`.
create or replace function public.consume_rate(p_key text, p_max int, p_window interval)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_hits int;
begin
  insert into private.rate_limits as r (key, window_start, hits) values (p_key, now(), 1)
  on conflict (key) do update set
    hits = case when r.window_start <= now() - p_window then 1 else r.hits + 1 end,
    window_start = case when r.window_start <= now() - p_window then now() else r.window_start end
  returning hits into v_hits;
  return v_hits <= p_max;
end $$;
revoke execute on function public.consume_rate(text, int, interval) from public, anon, authenticated;
grant execute on function public.consume_rate(text, int, interval) to service_role;

-- ─── 3. Daily spend caps per data provider ─────────────────────────────────
-- Paid requests (credits) per provider per UTC day, and cache hits that saved one. A cap stops a
-- bug or abuse from draining a provider balance overnight.
create table private.provider_spend (
  provider text not null,
  day date not null,
  spent numeric not null default 0,
  cached integer not null default 0,
  primary key (provider, day)
);
revoke all on private.provider_spend from public, anon, authenticated;

-- Takes `p_amount` from today's spend for `p_provider` if the total stays within `p_cap`.
create or replace function public.reserve_provider_spend(p_provider text, p_amount numeric, p_cap numeric)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_day date := (now() at time zone 'utc')::date;
  v_ok boolean;
begin
  insert into private.provider_spend (provider, day) values (p_provider, v_day) on conflict do nothing;
  update private.provider_spend s set spent = s.spent + p_amount
  where s.provider = p_provider and s.day = v_day and s.spent + p_amount <= p_cap
  returning true into v_ok;
  return coalesce(v_ok, false);
end $$;
revoke execute on function public.reserve_provider_spend(text, numeric, numeric) from public, anon, authenticated;
grant execute on function public.reserve_provider_spend(text, numeric, numeric) to service_role;

-- Gives back `p_amount` of today's spend (a request that failed without being charged).
create or replace function public.release_provider_spend(p_provider text, p_amount numeric)
returns void language sql security definer set search_path = '' as $$
  update private.provider_spend s set spent = greatest(s.spent - p_amount, 0)
  where s.provider = p_provider and s.day = (now() at time zone 'utc')::date;
$$;
revoke execute on function public.release_provider_spend(text, numeric) from public, anon, authenticated;
grant execute on function public.release_provider_spend(text, numeric) to service_role;

-- Records `p_hits` cache hits for `p_provider` today.
create or replace function public.record_cache_hits(p_provider text, p_hits int)
returns void language sql security definer set search_path = '' as $$
  insert into private.provider_spend as s (provider, day, cached) values (p_provider, (now() at time zone 'utc')::date, p_hits)
  on conflict (provider, day) do update set cached = s.cached + excluded.cached;
$$;
revoke execute on function public.record_cache_hits(text, int) from public, anon, authenticated;
grant execute on function public.record_cache_hits(text, int) to service_role;

-- Spend and cache hits per provider since `p_from` (for the weekly usage email).
create or replace function public.provider_spend_since(p_from date)
returns table (provider text, spent numeric, cached bigint)
language sql stable security definer set search_path = '' as $$
  select s.provider, sum(s.spent), sum(s.cached)::bigint from private.provider_spend s where s.day >= p_from group by s.provider;
$$;
revoke execute on function public.provider_spend_since(date) from public, anon, authenticated;
grant execute on function public.provider_spend_since(date) to service_role;

-- ─── 4. Shared cache of provider responses ─────────────────────────────────
-- Workspaces searching the same thing within minutes reuse one paid page. Public posts only; keyed
-- by a hash of the provider and request URL (never a key: those travel in headers).
create table private.source_cache (
  key text primary key,
  provider text not null,
  body jsonb not null,
  expires_at timestamptz not null
);
create index source_cache_expires_idx on private.source_cache (expires_at);
revoke all on private.source_cache from public, anon, authenticated;

create or replace function public.source_cache_get(p_key text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select c.body from private.source_cache c where c.key = p_key and c.expires_at > now();
$$;
create or replace function public.source_cache_put(p_key text, p_provider text, p_body jsonb, p_ttl interval)
returns void language sql security definer set search_path = '' as $$
  insert into private.source_cache as c (key, provider, body, expires_at) values (p_key, p_provider, p_body, now() + p_ttl)
  on conflict (key) do update set body = excluded.body, provider = excluded.provider, expires_at = excluded.expires_at;
$$;
revoke execute on function public.source_cache_get(text) from public, anon, authenticated;
revoke execute on function public.source_cache_put(text, text, jsonb, interval) from public, anon, authenticated;
grant execute on function public.source_cache_get(text) to service_role;
grant execute on function public.source_cache_put(text, text, jsonb, interval) to service_role;

-- Deletes expired cache entries, old rate-limit windows and spend older than 90 days.
create or replace function public.purge_expired()
returns void language sql security definer set search_path = '' as $$
  delete from private.source_cache where expires_at < now();
  delete from private.rate_limits where window_start < now() - interval '2 days';
  delete from private.provider_spend where day < (now() at time zone 'utc')::date - 90;
$$;
revoke execute on function public.purge_expired() from public, anon, authenticated;
grant execute on function public.purge_expired() to service_role;

-- ─── 5. Credits per search, for spending where leads come from ─────────────
alter table public.search_stats add column credits_used integer not null default 0;

-- ─── 6. Two-step sign-in, enforced by the database ─────────────────────────
-- Once someone turns on an authenticator app, a session that only passed the password step
-- (aal1) sees and changes nothing: not through the app, and not by calling the API directly with
-- a phished password.
create or replace function private.mfa_satisfied()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
    or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified');
$$;
revoke execute on function private.mfa_satisfied() from public, anon;
grant execute on function private.mfa_satisfied() to authenticated, service_role;

do $$
declare t record;
begin
  for t in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
  loop
    execute format('drop policy if exists "mfa: second step required" on public.%I', t.relname);
    execute format(
      'create policy "mfa: second step required" on public.%I as restrictive for all to authenticated using ((select private.mfa_satisfied())) with check ((select private.mfa_satisfied()))',
      t.relname);
  end loop;
end $$;
