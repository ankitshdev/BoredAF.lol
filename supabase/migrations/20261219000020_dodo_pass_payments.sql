-- rt: Dodo Payments checkout for the one-time 7-day Weekly Pass
--
-- Flow:
--   1. POST /api/payments/checkout creates a Dodo Payments hosted Checkout
--      Session for the Weekly Pass product. The session's metadata carries
--      the buyer's Supabase user id. The route requires a signed-in
--      non-anonymous account and refuses to start a purchase while a pass is
--      already active.
--   2. Dodo redirects the buyer to /pass/return after checkout, and sends a
--      signed `payment.succeeded` webhook to /api/payments/webhook.
--   3. The webhook calls fulfill_dodo_pass() (service_role only) which
--      records the payment id once (unique) and extends the pass by 7 days.
--      Replayed/duplicate webhooks never grant a second time.
--
-- Checkout stays off until both:
--   * the Worker has the Dodo env secrets (see README), and
--   * app_settings.pass_checkout_enabled is true.
-- get_my_pass() exposes this as `checkout_available` so the account dialog
-- can show the "Get Weekly Pass" button only when checkout is ready.

-- Dodo Payments is a payment source alongside the existing admin/stripe
-- hooks. (Dev activation still inserts source = 'dev' via activate_dev_pass.)
alter table public.passes
  drop constraint if exists passes_source_check;
alter table public.passes
  add constraint passes_source_check
  check (source in ('dev', 'admin', 'stripe', 'promo', 'dodo'));

-- One row per fulfilled Dodo payment. provider_payment_id is UNIQUE, which
-- makes fulfillment idempotent across webhook retries and replays.
create table public.pass_payments (
  id                  uuid primary key default gen_random_uuid(),
  provider            text not null default 'dodo'
                      check (provider = 'dodo'),
  provider_payment_id text not null unique,
  provider_session_id text,
  user_id             uuid not null references auth.users (id) on delete cascade,
  amount              integer,
  currency            text,
  days                integer not null default 7
                      check (days between 1 and 365),
  created_at          timestamptz not null default now()
);

create index pass_payments_user_idx
  on public.pass_payments (user_id, created_at desc);

-- Server-only: no client grants and no RLS policies (service_role bypasses RLS).
alter table public.pass_payments enable row level security;
revoke all on public.pass_payments from public, anon, authenticated;
grant all on public.pass_payments to service_role;

insert into public.app_settings (key, value)
values ('pass_checkout_enabled', 'false'::jsonb)
on conflict (key) do nothing;

-- Extend the server-side grant helper with the Dodo source. Same semantics:
-- renewals extend from max(now(), latest expiry).
create or replace function public.grant_weekly_pass(
  p_user_id uuid,
  p_days    integer default 7,
  p_source  text default 'admin'
)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_base    timestamptz;
  v_expires timestamptz;
begin
  if p_user_id is null then
    raise exception 'Invalid user.' using errcode = 'P0001';
  end if;
  if p_days is null or p_days < 1 or p_days > 365 then
    raise exception 'Days must be between 1 and 365.' using errcode = 'P0001';
  end if;
  if p_source not in ('admin', 'stripe', 'promo', 'dodo') then
    raise exception 'Unknown pass source.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from auth.users u where u.id = p_user_id) then
    raise exception 'User not found.' using errcode = 'P0001';
  end if;

  select greatest(now(), coalesce(max(p.expires_at), now()))
    into v_base
  from public.passes p
  where p.user_id = p_user_id;

  v_expires := v_base + make_interval(days => p_days);

  insert into public.passes (user_id, plan, granted_at, expires_at, source)
  values (p_user_id, 'weekly', now(), v_expires, p_source);

  return v_expires;
end $$;

-- Idempotent fulfillment for the Dodo webhook (service_role only).
-- Records the payment id first; the UNIQUE constraint guarantees a retried
-- or replayed event can never extend the pass twice. Insert + grant are in
-- one transaction, so a failed grant rolls the payment record back and the
-- webhook retry can succeed later.
create or replace function public.fulfill_dodo_pass(
  p_payment_id text,
  p_session_id text,
  p_user_id    uuid,
  p_amount     integer,
  p_currency   text,
  p_days       integer default 7
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row_id  uuid;
  v_days    integer := coalesce(p_days, 7);
  v_expires timestamptz;
begin
  if p_payment_id is null or length(btrim(p_payment_id)) = 0 then
    raise exception 'Missing payment id.' using errcode = 'P0001';
  end if;
  if p_user_id is null then
    raise exception 'Missing user id.' using errcode = 'P0001';
  end if;
  if v_days < 1 or v_days > 365 then
    raise exception 'Days must be between 1 and 365.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from auth.users u where u.id = p_user_id) then
    raise exception 'User not found.' using errcode = 'P0001';
  end if;

  insert into public.pass_payments (
    provider, provider_payment_id, provider_session_id, user_id, amount, currency, days
  )
  values (
    'dodo', btrim(p_payment_id), nullif(btrim(coalesce(p_session_id, '')), ''), p_user_id,
    p_amount, p_currency, v_days
  )
  on conflict (provider_payment_id) do nothing
  returning id into v_row_id;

  if v_row_id is null then
    -- Payment was already fulfilled earlier. Return the current expiry and
    -- never grant again.
    select max(p.expires_at)
      into v_expires
    from public.passes p
    where p.user_id = p_user_id;
    return jsonb_build_object(
      'fulfilled', false,
      'already_processed', true,
      'expires_at', v_expires
    );
  end if;

  v_expires := public.grant_weekly_pass(p_user_id, v_days, 'dodo');

  return jsonb_build_object(
    'fulfilled', true,
    'already_processed', false,
    'expires_at', v_expires
  );
end $$;

revoke execute on function public.fulfill_dodo_pass(text, text, uuid, integer, text, integer)
  from public, anon, authenticated;
grant execute on function public.fulfill_dodo_pass(text, text, uuid, integer, text, integer)
  to service_role;

-- Expose whether checkout is configured so the account dialog can show the
-- buy button only when it will work.
create or replace function public.get_my_pass()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := auth.uid();
  v_expires  timestamptz;
  v_plan     text;
  v_dev      boolean := false;
  v_checkout boolean := false;
begin
  if v_uid is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;

  select p.expires_at, p.plan
    into v_expires, v_plan
  from public.passes p
  where p.user_id = v_uid
    and p.expires_at > now()
  order by p.expires_at desc
  limit 1;

  select coalesce((s.value)::text::boolean, false)
    into v_dev
  from public.app_settings s
  where s.key = 'allow_dev_pass_activation';
  v_dev := coalesce(v_dev, false);

  select coalesce((s.value)::text::boolean, false)
    into v_checkout
  from public.app_settings s
  where s.key = 'pass_checkout_enabled';
  v_checkout := coalesce(v_checkout, false);

  return jsonb_build_object(
    'active', v_expires is not null,
    'plan', v_plan,
    'expires_at', v_expires,
    'cosmetics', public.effective_cosmetics(v_uid),
    'dev_activation_available', v_dev,
    'checkout_available', v_checkout,
    'server_time', now()
  );
end $$;
