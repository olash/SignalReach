-- Search health per keyword and platform, so scheduled scans can skip paid searches that keep
-- coming back with nothing useful, and so the Listening page can say which keywords work.
-- Additive: no existing data changes.

create table public.search_stats (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  platform public.platform not null,
  term text not null,
  searches integer not null default 0,
  -- Posts the provider returned, posts that passed the filters, and new posts that scored at or
  -- above the workspace's minimum score.
  returned integer not null default 0,
  kept integer not null default 0,
  useful integer not null default 0,
  -- Searches in a row that found nothing useful. Scheduled scans wait longer as this grows.
  empty_streak integer not null default 0,
  last_searched_at timestamptz,
  last_useful_at timestamptz,
  next_search_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, platform, term)
);

alter table public.search_stats enable row level security;
-- Members can read their workspace's stats. Only the scan pipeline (service role) writes them.
create policy "search_stats: members read" on public.search_stats for select to authenticated
  using ((select private.is_workspace_member(workspace_id)));

-- How many posts each filter removed in a scan, and how many paid searches it skipped.
alter table public.scan_runs
  add column filtered jsonb not null default '{}'::jsonb,
  add column skipped integer not null default 0;
