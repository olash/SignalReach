-- Frequent scans on any Vercel plan.
--
-- Vercel's Hobby plan only runs cron jobs once a day, but paid plans promise scans every
-- 6 hours (Pro) or every hour (Agency). So the database calls the scan endpoint itself every
-- 15 minutes; the endpoint then scans only the workspaces that are due.
--
-- Nothing happens until two Vault secrets exist (set them once per deployment):
--   select vault.create_secret('https://your-domain.com', 'signalreach_site_url');
--   select vault.create_secret('<CRON_SECRET>', 'signalreach_cron_secret');
-- Local development and CI never set them, so there the job is a no-op.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create schema if not exists private;
revoke all on schema private from public;

create or replace function private.trigger_scheduled_scan()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  site text;
  secret text;
begin
  select decrypted_secret into site from vault.decrypted_secrets where name = 'signalreach_site_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'signalreach_cron_secret';
  if site is null or secret is null then
    return;
  end if;
  perform net.http_get(
    url := rtrim(site, '/') || '/api/cron/scan',
    headers := jsonb_build_object('Authorization', 'Bearer ' || secret),
    timeout_milliseconds := 290000
  );
end;
$$;

revoke all on function private.trigger_scheduled_scan() from public;

select cron.schedule('signalreach-scan', '*/15 * * * *', 'select private.trigger_scheduled_scan()');
