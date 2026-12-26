-- Security hardening from the Supabase database advisor.

-- 1. Pin search_path on the two functions that didn't set one.
alter function public.touch_updated_at() set search_path = '';
alter function public.effective_plan(public.profiles) set search_path = '';

-- 2. Trigger functions are never meant to be called through the API. Triggers still fire:
--    EXECUTE is only checked when a trigger is created, not when it runs.
revoke execute on function public.add_owner_membership() from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- 3. Move the RLS membership helpers out of the API-exposed schema. Policies reference
--    functions by OID, so they keep working after the move. Signed-in users still need
--    EXECUTE because policies run with the caller's privileges.
alter function public.is_workspace_member(uuid) set schema private;
alter function public.is_workspace_admin(uuid) set schema private;
alter function private.is_workspace_member(uuid) set search_path = '';
alter function private.is_workspace_admin(uuid) set search_path = '';
revoke execute on function private.is_workspace_member(uuid) from public, anon;
revoke execute on function private.is_workspace_admin(uuid) from public, anon;
grant usage on schema private to authenticated, service_role;
grant execute on function private.is_workspace_member(uuid) to authenticated, service_role;
grant execute on function private.is_workspace_admin(uuid) to authenticated, service_role;
