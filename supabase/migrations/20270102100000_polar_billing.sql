-- Billing moves from Lemon Squeezy to Polar (merchant of record). No Lemon Squeezy store was ever
-- connected, so the ls_* columns are empty and can go.
alter table public.profiles
  drop column if exists ls_customer_id,
  drop column if exists ls_subscription_id,
  drop column if exists ls_variant_id,
  drop column if exists ls_portal_url,
  add column polar_customer_id text,
  add column polar_subscription_id text,
  add column polar_product_id text,
  -- The subscription's modified_at from the last webhook applied, so a late, older event can't undo a newer one.
  add column polar_synced_at timestamptz;

create index profiles_polar_subscription_idx on public.profiles (polar_subscription_id) where polar_subscription_id is not null;
create index profiles_polar_customer_idx on public.profiles (polar_customer_id) where polar_customer_id is not null;

-- Browsers keep their column-level update grant (full_name, avatar_url, onboarded_at); only the
-- server, with the service role, writes these.
