-- Performance advisor fixes. Evaluate auth.uid() once per query instead of once per row, merge
-- the two SELECT policies on profiles into one, and index foreign keys used by joins and
-- cascading deletes. Access rules are unchanged.

drop policy "profiles: read own" on public.profiles;
drop policy "profiles: read co-members" on public.profiles;
-- You can read your own profile, and co-members can see each other's names on member lists.
create policy "profiles: read own or co-members" on public.profiles for select to authenticated
  using (
    id = (select auth.uid())
    or exists (
      select 1 from public.workspace_members me
      join public.workspace_members them on them.workspace_id = me.workspace_id
      where me.user_id = (select auth.uid()) and them.user_id = profiles.id
    )
  );

drop policy "profiles: update own" on public.profiles;
create policy "profiles: update own" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

drop policy "usage: read own" on public.usage_counters;
create policy "usage: read own" on public.usage_counters for select to authenticated
  using (user_id = (select auth.uid()));

create index if not exists drafts_created_by_idx on public.drafts (created_by);
create index if not exists drafts_workspace_idx on public.drafts (workspace_id);
create index if not exists scan_runs_created_by_idx on public.scan_runs (created_by);
create index if not exists signals_scan_run_idx on public.signals (scan_run_id);
create index if not exists workspace_invites_invited_by_idx on public.workspace_invites (invited_by);
