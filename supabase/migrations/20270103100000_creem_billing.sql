-- Billing moves from Lemon Squeezy to Creem (merchant of record). No Lemon Squeezy store was ever
-- connected, so the ls_* columns are empty and can go.
alter table public.profiles
  drop column if exists ls_customer_id,
  drop column if exists ls_subscription_id,
  drop column if exists ls_variant_id,
  drop column if exists ls_portal_url,
  add column creem_customer_id text,
  add column creem_subscription_id text,
  add column creem_product_id text,
  -- The subscription's updated_at from the last event applied, so a late, older event can't undo a newer one.
  add column creem_synced_at timestamptz;

create index profiles_creem_subscription_idx on public.profiles (creem_subscription_id) where creem_subscription_id is not null;
create index profiles_creem_customer_idx on public.profiles (creem_customer_id) where creem_customer_id is not null;

-- Browsers keep their column-level update grant (full_name, avatar_url, onboarded_at); only the
-- server, with the service role, writes these.
