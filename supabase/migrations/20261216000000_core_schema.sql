-- SignalReach core schema
-- Principles:
--   * Every table has RLS enabled.
--   * The browser (role `authenticated`) can READ what its workspaces own, and can UPDATE a
--     small whitelist of columns. Anything that is metered or plan-limited (creating workspaces,
--     keywords, drafts, scans) is written by server code with the service role after it has
--     checked membership and plan limits. That way limits can't be bypassed from the browser.

-- ─── Types ──────────────────────────────────────────────────────────────────
create type public.plan_tier as enum ('free', 'pro', 'agency');
create type public.persona as enum ('freelancer', 'agency', 'saas');
create type public.platform as enum ('reddit', 'twitter', 'linkedin', 'hackernews', 'bluesky');
create type public.signal_status as enum ('new', 'saved', 'replied', 'conversation', 'won', 'lost', 'archived');
create type public.intent_type as enum ('buying', 'recommendation', 'hiring', 'competitor_pain', 'question', 'other');
create type public.keyword_kind as enum ('include', 'exclude');
create type public.member_role as enum ('owner', 'admin', 'member');
create type public.scan_trigger as enum ('manual', 'schedule', 'onboarding');
create type public.scan_status as enum ('queued', 'running', 'succeeded', 'partial', 'failed');

-- ─── Helpers ────────────────────────────────────────────────────────────────
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ─── Profiles (1:1 with auth.users) ─────────────────────────────────────────
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text check (char_length(full_name) <= 120),
  avatar_url text,
  plan public.plan_tier not null default 'free',
  -- Lemon Squeezy subscription status: on_trial | active | paused | past_due | unpaid | cancelled | expired
  plan_status text not null default 'active',
  plan_renews_at timestamptz,
  plan_ends_at timestamptz,
  ls_customer_id text,
  ls_subscription_id text,
  ls_variant_id text,
  ls_portal_url text,
  onboarded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();

-- The plan a user is entitled to *right now*.
create or replace function public.effective_plan(p public.profiles)
returns public.plan_tier language sql stable as $$
  select case
    when p.plan = 'free' then 'free'::public.plan_tier
    when p.plan_status in ('active', 'on_trial', 'past_due') then p.plan
    when p.plan_status = 'cancelled' and p.plan_ends_at is not null and p.plan_ends_at > now() then p.plan
    else 'free'::public.plan_tier
  end
$$;

-- ─── Workspaces ─────────────────────────────────────────────────────────────
create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  persona public.persona not null default 'saas',
  website_url text,
  product_name text check (char_length(product_name) <= 120),
  offer_summary text check (char_length(offer_summary) <= 2000),
  ideal_customer text check (char_length(ideal_customer) <= 1000),
  pain_points text[] not null default '{}',
  competitors text[] not null default '{}',
  reply_tone text not null default 'friendly',
  reply_signature text check (char_length(reply_signature) <= 200),
  platforms public.platform[] not null default '{reddit,twitter,hackernews}',
  min_score int not null default 50 check (min_score between 0 and 100),
  excluded_communities text[] not null default '{}',
  alert_min_score int not null default 75 check (alert_min_score between 0 and 100),
  slack_webhook_url text check (slack_webhook_url is null or slack_webhook_url ~ '^https://'),
  email_digest boolean not null default true,
  last_scan_at timestamptz,
  next_scan_at timestamptz default now(),
  scan_lock_until timestamptz,
  last_digest_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index workspaces_owner_idx on public.workspaces (owner_id);
create index workspaces_next_scan_idx on public.workspaces (next_scan_at);
create trigger workspaces_touch before update on public.workspaces
  for each row execute function public.touch_updated_at();

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.member_role not null default 'member',
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index workspace_members_user_idx on public.workspace_members (user_id);

create table public.workspace_invites (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  email text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role public.member_role not null default 'member' check (role <> 'owner'),
  invited_by uuid references public.profiles (id) on delete set null,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index workspace_invites_unique on public.workspace_invites (workspace_id, lower(email));

-- Owner is always a member.
create or replace function public.add_owner_membership()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.workspace_members (workspace_id, user_id, role)
  values (new.id, new.owner_id, 'owner')
  on conflict do nothing;
  return new;
end $$;
create trigger workspaces_add_owner after insert on public.workspaces
  for each row execute function public.add_owner_membership();

-- Membership checks used by RLS. SECURITY DEFINER avoids recursive RLS on workspace_members.
create or replace function public.is_workspace_member(ws uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = ws and m.user_id = auth.uid()
  )
$$;

create or replace function public.is_workspace_admin(ws uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = ws and m.user_id = auth.uid() and m.role in ('owner', 'admin')
  )
$$;

-- ─── Keywords ───────────────────────────────────────────────────────────────
create table public.keywords (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  term text not null check (char_length(btrim(term)) between 2 and 100),
  kind public.keyword_kind not null default 'include',
  created_at timestamptz not null default now()
);
create unique index keywords_unique on public.keywords (workspace_id, kind, lower(btrim(term)));

-- ─── Scan runs ──────────────────────────────────────────────────────────────
create table public.scan_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  trigger public.scan_trigger not null,
  status public.scan_status not null default 'queued',
  started_at timestamptz,
  finished_at timestamptz,
  fetched int not null default 0,
  matched int not null default 0,
  inserted int not null default 0,
  errors jsonb not null default '[]',
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index scan_runs_ws_idx on public.scan_runs (workspace_id, created_at desc);

-- ─── Signals ────────────────────────────────────────────────────────────────
create table public.signals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  scan_run_id uuid references public.scan_runs (id) on delete set null,
  platform public.platform not null,
  external_id text not null,
  url text,
  title text,
  content text not null,
  author_handle text,
  author_name text,
  author_url text,
  author_avatar text,
  community text,
  posted_at timestamptz,
  engagement jsonb not null default '{}',
  matched_keywords text[] not null default '{}',
  score int check (score between 0 and 100),
  intent public.intent_type,
  score_reason text,
  status public.signal_status not null default 'new',
  notes text check (char_length(notes) <= 5000),
  replied_at timestamptz,
  alerted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, platform, external_id)
);
create index signals_inbox_idx on public.signals (workspace_id, status, score desc nulls last, posted_at desc);
create index signals_created_idx on public.signals (workspace_id, created_at desc);
create trigger signals_touch before update on public.signals
  for each row execute function public.touch_updated_at();

-- ─── Drafts ─────────────────────────────────────────────────────────────────
create table public.drafts (
  id uuid primary key default gen_random_uuid(),
  signal_id uuid not null references public.signals (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  content text not null,
  tone text,
  instructions text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index drafts_signal_idx on public.drafts (signal_id, created_at desc);

-- ─── Usage metering ─────────────────────────────────────────────────────────
create table public.usage_counters (
  user_id uuid not null references public.profiles (id) on delete cascade,
  period date not null,
  drafts int not null default 0,
  manual_scans int not null default 0,
  primary key (user_id, period)
);

-- Atomically consume one unit of a monthly quota. Returns false when the limit is reached.
create or replace function public.consume_usage(p_user uuid, p_kind text, p_limit int)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_period date := date_trunc('month', now())::date;
  v_ok boolean;
begin
  if p_kind not in ('drafts', 'manual_scans') then
    raise exception 'unknown usage kind %', p_kind;
  end if;
  insert into public.usage_counters (user_id, period) values (p_user, v_period)
  on conflict do nothing;
  execute format(
    'update public.usage_counters set %1$I = %1$I + 1 where user_id = $1 and period = $2 and %1$I < $3 returning true',
    p_kind
  ) into v_ok using p_user, v_period, p_limit;
  return coalesce(v_ok, false);
end $$;

-- ─── New-user bootstrap ─────────────────────────────────────────────────────
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name, avatar_url)
  values (
    new.id,
    coalesce(new.email, ''),
    nullif(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'), ''),
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do nothing;

  -- Accept any pending workspace invites for this email.
  insert into public.workspace_members (workspace_id, user_id, role)
  select i.workspace_id, new.id, i.role
  from public.workspace_invites i
  where lower(i.email) = lower(new.email) and i.accepted_at is null
  on conflict do nothing;

  update public.workspace_invites set accepted_at = now()
  where lower(email) = lower(new.email) and accepted_at is null;

  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ─── Scheduler support (service role only) ──────────────────────────────────
-- Claims up to p_limit workspaces that are due for a scan, locking them for 10 minutes so
-- overlapping cron invocations never process the same workspace twice.
create or replace function public.claim_due_workspaces(p_limit int default 5)
returns setof public.workspaces language plpgsql security definer set search_path = public as $$
begin
  return query
  update public.workspaces w
  set scan_lock_until = now() + interval '10 minutes'
  where w.id in (
    select w2.id from public.workspaces w2
    where (w2.next_scan_at is null or w2.next_scan_at <= now())
      and (w2.scan_lock_until is null or w2.scan_lock_until < now())
      and exists (select 1 from public.keywords k where k.workspace_id = w2.id and k.kind = 'include')
    order by w2.next_scan_at nulls first
    limit p_limit
    for update skip locked
  )
  returning w.*;
end $$;

-- ─── Analytics (security invoker: RLS applies) ──────────────────────────────
create or replace function public.workspace_daily_stats(p_workspace uuid, p_days int default 30)
returns table (day date, platform public.platform, total bigint, high_intent bigint)
language sql stable security invoker set search_path = public as $$
  select date_trunc('day', coalesce(s.posted_at, s.created_at) at time zone 'utc')::date as day, s.platform,
         count(*) as total,
         count(*) filter (where s.score >= 70) as high_intent
  from public.signals s
  where s.workspace_id = p_workspace
    and coalesce(s.posted_at, s.created_at) >= date_trunc('day', now() at time zone 'utc') at time zone 'utc' - make_interval(days => greatest(1, least(p_days, 365)) - 1)
  group by 1, 2
  order by 1, 2
$$;

create or replace function public.workspace_status_counts(p_workspace uuid, p_days int default 30)
returns table (status public.signal_status, total bigint)
language sql stable security invoker set search_path = public as $$
  select s.status, count(*) from public.signals s
  where s.workspace_id = p_workspace
    and coalesce(s.posted_at, s.created_at) >= date_trunc('day', now() at time zone 'utc') at time zone 'utc' - make_interval(days => greatest(1, least(p_days, 365)) - 1)
  group by 1
$$;

create or replace function public.workspace_keyword_stats(p_workspace uuid, p_days int default 30)
returns table (keyword text, total bigint, high_intent bigint, engaged bigint)
language sql stable security invoker set search_path = public as $$
  select k.keyword, count(*),
         count(*) filter (where s.score >= 70),
         count(*) filter (where s.status in ('replied', 'conversation', 'won'))
  from public.signals s, unnest(s.matched_keywords) as k(keyword)
  where s.workspace_id = p_workspace
    and coalesce(s.posted_at, s.created_at) >= date_trunc('day', now() at time zone 'utc') at time zone 'utc' - make_interval(days => greatest(1, least(p_days, 365)) - 1)
  group by 1
  order by 2 desc
  limit 50
$$;

-- ─── Row Level Security ─────────────────────────────────────────────────────
alter table public.profiles enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.workspace_invites enable row level security;
alter table public.keywords enable row level security;
alter table public.scan_runs enable row level security;
alter table public.signals enable row level security;
alter table public.drafts enable row level security;
alter table public.usage_counters enable row level security;

create policy "profiles: read own" on public.profiles for select to authenticated
  using (id = auth.uid());
create policy "profiles: update own" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- Co-members can see each other's names on member lists.
create policy "profiles: read co-members" on public.profiles for select to authenticated
  using (exists (
    select 1 from public.workspace_members me
    join public.workspace_members them on them.workspace_id = me.workspace_id
    where me.user_id = auth.uid() and them.user_id = profiles.id
  ));

create policy "workspaces: members read" on public.workspaces for select to authenticated
  using (public.is_workspace_member(id));
create policy "workspaces: admins update" on public.workspaces for update to authenticated
  using (public.is_workspace_admin(id)) with check (public.is_workspace_admin(id));

create policy "members: members read" on public.workspace_members for select to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "invites: admins read" on public.workspace_invites for select to authenticated
  using (public.is_workspace_admin(workspace_id));

create policy "keywords: members read" on public.keywords for select to authenticated
  using (public.is_workspace_member(workspace_id));
create policy "keywords: members delete" on public.keywords for delete to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "scan_runs: members read" on public.scan_runs for select to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "signals: members read" on public.signals for select to authenticated
  using (public.is_workspace_member(workspace_id));
create policy "signals: members update" on public.signals for update to authenticated
  using (public.is_workspace_member(workspace_id)) with check (public.is_workspace_member(workspace_id));

create policy "drafts: members read" on public.drafts for select to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "usage: read own" on public.usage_counters for select to authenticated
  using (user_id = auth.uid());

-- ─── Column-level privileges ────────────────────────────────────────────────
-- Supabase grants ALL on public tables to anon/authenticated by default. Narrow that down.
revoke all on all tables in schema public from anon;
revoke insert, update, delete on all tables in schema public from authenticated;

grant update (full_name, avatar_url, onboarded_at) on public.profiles to authenticated;
grant update (
  name, persona, website_url, product_name, offer_summary, ideal_customer, pain_points,
  competitors, reply_tone, reply_signature, platforms, min_score, excluded_communities,
  alert_min_score, slack_webhook_url, email_digest
) on public.workspaces to authenticated;
grant update (status, notes, replied_at) on public.signals to authenticated;
grant delete on public.keywords to authenticated;

-- Server-only functions.
revoke execute on function public.consume_usage(uuid, text, int) from public, anon, authenticated;
revoke execute on function public.claim_due_workspaces(int) from public, anon, authenticated;
grant execute on function public.consume_usage(uuid, text, int) to service_role;
grant execute on function public.claim_due_workspaces(int) to service_role;
