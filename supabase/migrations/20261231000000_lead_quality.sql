-- Lead quality: a search plan per workspace, one signal per post however often it was posted,
-- details pulled out of each lead, and two fields that say what fits the business.
-- Additive: no existing data changes.

-- The short buyer terms, competitor names and communities each scan searches. Built from the
-- offer and keywords, and rebuilt by the scan pipeline when they change. Service role writes it.
alter table public.workspaces
  add column search_plan jsonb,
  -- Where the business works ("UK and Europe", "remote, worldwide"). Empty means anywhere.
  add column service_area text check (char_length(service_area) <= 200),
  -- What the business doesn't do, so requests for it aren't scored as leads.
  add column not_offered text check (char_length(not_offered) <= 500);

grant update (service_area, not_offered) on public.workspaces to authenticated;

alter table public.signals
  -- The post's text without links, hashtags and mentions: the same post cross-posted to several
  -- communities, or posted again a day later, has the same key and is stored once.
  add column content_key text,
  -- The other communities the same post appeared in.
  add column also_in text[] not null default '{}',
  -- What the AI pulled out of the post: budget, deadline, location.
  add column details jsonb not null default '{}'::jsonb;

create index signals_content_key_idx on public.signals (workspace_id, content_key) where content_key is not null;
-- Posts the AI couldn't score are retried on the next scan.
create index signals_unscored_idx on public.signals (workspace_id, created_at) where score is null;

-- Each scan's funnel per network (fetched, filtered, scored, inserted), for the inbox summary.
alter table public.scan_runs add column by_platform jsonb not null default '{}';
