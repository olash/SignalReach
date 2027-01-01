-- Browsers read; only server code writes. Apply after the code that writes through server
-- actions is deployed (older code wrote signal status and profile names as the user).
-- Every change goes through server actions, which check membership and plan limits and then
-- write with the service role. Signed-in users keep read access under RLS and lose their write
-- grants, so a stolen session can't skip those checks (for example to set an
-- alert webhook the app would refuse).
revoke insert, update, delete, truncate on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke insert, update, delete, truncate on tables from anon, authenticated;
drop policy if exists "profiles: update own" on public.profiles;
drop policy if exists "workspaces: admins update" on public.workspaces;
drop policy if exists "keywords: members delete" on public.keywords;
drop policy if exists "signals: members update" on public.signals;
