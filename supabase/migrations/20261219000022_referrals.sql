-- =============================================================
-- Referral links: who invited whom.
--
-- * Each user gets a random 8-character code (never their user id),
--   created on first use by get_my_referral_code().
-- * A brand-new user who arrived via /?ref=<code> calls
--   claim_referral(code) after setup. Only accounts created in the
--   last 24 hours can be credited, never yourself, and only once.
-- * Both tables are server-only: no client grants or policies.
--
-- Report (SQL editor):
--   select c.code, count(r.*) as joined
--   from public.referral_codes c
--   left join public.referrals r on r.referrer_id = c.user_id
--   group by c.code order by joined desc;
-- =============================================================

create table if not exists public.referral_codes (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  code       text not null unique check (code ~ '^[a-z0-9]{8}$'),
  created_at timestamptz not null default now()
);

create table if not exists public.referrals (
  referred_id uuid primary key references auth.users (id) on delete cascade,
  referrer_id uuid not null references auth.users (id) on delete cascade,
  code        text not null,
  created_at  timestamptz not null default now(),
  check (referred_id <> referrer_id)
);

create index if not exists referrals_referrer_idx on public.referrals (referrer_id);

alter table public.referral_codes enable row level security;
alter table public.referrals enable row level security;
revoke all on public.referral_codes from anon, authenticated;
revoke all on public.referrals from anon, authenticated;

-- Returns { code, joined } for the caller, creating the code if needed.
create or replace function public.get_my_referral_code()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_code   text;
  v_joined integer;
begin
  if v_uid is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;

  select code into v_code from public.referral_codes where user_id = v_uid;
  while v_code is null loop
    begin
      insert into public.referral_codes (user_id, code)
      values (v_uid, substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))
      returning code into v_code;
    exception when unique_violation then
      -- Code collision (or a concurrent insert for this user): retry/read.
      select code into v_code from public.referral_codes where user_id = v_uid;
    end;
  end loop;

  select count(*) into v_joined from public.referrals where referrer_id = v_uid;
  return jsonb_build_object('code', v_code, 'joined', v_joined);
end $$;

-- Credits the code's owner for inviting the caller. Returns true if recorded.
create or replace function public.claim_referral(p_code text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := auth.uid();
  v_referrer uuid;
  v_code     text := lower(btrim(coalesce(p_code, '')));
begin
  if v_uid is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;
  if v_code !~ '^[a-z0-9]{8}$' then
    return false;
  end if;

  select user_id into v_referrer from public.referral_codes where code = v_code;
  if v_referrer is null or v_referrer = v_uid then
    return false;
  end if;

  -- Only new users: existing users can't retro-credit a friend.
  if not exists (
    select 1 from auth.users u
    where u.id = v_uid and u.created_at > now() - interval '24 hours'
  ) then
    return false;
  end if;

  insert into public.referrals (referred_id, referrer_id, code)
  values (v_uid, v_referrer, v_code)
  on conflict (referred_id) do nothing;
  return found;
end $$;

revoke execute on function public.get_my_referral_code() from public, anon;
grant execute on function public.get_my_referral_code() to authenticated, service_role;
revoke execute on function public.claim_referral(text) from public, anon;
grant execute on function public.claim_referral(text) to authenticated, service_role;
