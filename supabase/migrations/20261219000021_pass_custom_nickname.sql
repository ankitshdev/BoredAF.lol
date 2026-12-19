-- =============================================================
-- Custom nicknames are a Weekly Pass perk.
--
-- 1. Without an active pass, a nickname must be a generated one
--    (Adjective + Animal + optional 2-digit number, the same word
--    lists as lib/nickname.ts). With a pass, any valid nickname.
-- 2. sessions.nickname_is_custom marks pass-chosen nicknames; when
--    the pass expires they are switched back to a random nickname
--    (every minute via pg_cron, and immediately via
--    sync_my_nickname() when the client sees the pass end).
-- 3. Clients may no longer write public.sessions directly: every
--    change goes through the security-definer RPCs below, so the
--    rule cannot be bypassed with a plain table UPDATE.
-- =============================================================

alter table public.sessions
  add column if not exists nickname_is_custom boolean not null default false;

revoke insert, update on public.sessions from anon, authenticated;

-- Keep in sync with ADJECTIVES / ANIMALS in lib/nickname.ts.
create or replace function public.is_random_nickname(p_nickname text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_nickname, '') ~ (
    '^(Curious|Brave|Quiet|Witty|Calm|Sunny|Cosmic|Mellow|Swift|Cozy|Sneaky|Happy|Lucky|Bold|Shy|Zesty)'
    || '(Otter|Fox|Panda|Falcon|Lynx|Koala|Heron|Badger|Seal|Hedgehog|Owl|Whale|Marmot|Puffin|Finch)'
    || '([1-9][0-9])?$'
  );
$$;

create or replace function public.random_nickname()
returns text
language sql
volatile
set search_path = ''
as $$
  select
    (array['Curious','Brave','Quiet','Witty','Calm','Sunny','Cosmic','Mellow',
           'Swift','Cozy','Sneaky','Happy','Lucky','Bold','Shy','Zesty'])[1 + floor(random() * 16)::int]
    || (array['Otter','Fox','Panda','Falcon','Lynx','Koala','Heron','Badger',
              'Seal','Hedgehog','Owl','Whale','Marmot','Puffin','Finch'])[1 + floor(random() * 15)::int]
    || case when random() < 0.5 then '' else (10 + floor(random() * 90)::int)::text end;
$$;

-- Raises unless the nickname is valid and allowed for this user.
create or replace function public.assert_nickname_allowed(p_user_id uuid, p_nickname text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if coalesce(p_nickname, '') !~ '^[A-Za-z0-9 ._\-]{2,24}$' then
    raise exception 'Nickname must be 2-24 characters using letters, numbers, spaces, dots, dashes or underscores.'
      using errcode = 'P0001';
  end if;
  if not public.is_random_nickname(p_nickname)
     and not public.has_active_pass(p_user_id) then
    raise exception 'Choosing your own nickname is a Weekly Pass perk.'
      using errcode = 'P0001';
  end if;
end $$;

create or replace function public.update_nickname(p_nickname text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_nick text := btrim(coalesce(p_nickname, ''));
begin
  if v_uid is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;
  perform public.assert_nickname_allowed(v_uid, v_nick);

  update public.sessions
  set nickname = v_nick,
      nickname_is_custom = not public.is_random_nickname(v_nick)
  where user_id = v_uid;
end $$;

create or replace function public.create_session(
  p_nickname      text,
  p_age_confirmed boolean,
  p_country       text default null,
  p_city          text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_nick    text := btrim(coalesce(p_nickname, ''));
  v_country text := nullif(btrim(coalesce(p_country, '')), '');
  v_city    text := nullif(btrim(coalesce(p_city, '')), '');
begin
  if v_uid is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;
  if p_age_confirmed is not true then
    raise exception 'Age confirmation (18+) is required.' using errcode = 'P0001';
  end if;
  perform public.assert_nickname_allowed(v_uid, v_nick);

  insert into public.sessions (user_id, nickname, nickname_is_custom, age_confirmed, is_active, last_seen_at, country, city)
  values (v_uid, v_nick, not public.is_random_nickname(v_nick), true, true, now(), v_country, v_city)
  on conflict (user_id) do update
    set nickname           = excluded.nickname,
        nickname_is_custom = excluded.nickname_is_custom,
        is_active          = true,
        age_confirmed      = true,
        last_seen_at       = now(),
        country            = coalesce(excluded.country, public.sessions.country),
        city               = coalesce(excluded.city, public.sessions.city);

  insert into public.presence (user_id)
  values (v_uid)
  on conflict (user_id) do nothing;
end $$;

-- Switches expired-pass custom nicknames back to random ones.
create or replace function public.reset_expired_custom_nicknames()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.sessions s
  set nickname = public.random_nickname(),
      nickname_is_custom = false
  where s.nickname_is_custom
    and not public.has_active_pass(s.user_id);
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- Caller's own check, for an immediate switch when the pass ends.
-- Returns the (possibly new) nickname.
create or replace function public.sync_my_nickname()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_nick text;
begin
  if v_uid is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;

  update public.sessions
  set nickname = public.random_nickname(),
      nickname_is_custom = false
  where user_id = v_uid
    and nickname_is_custom
    and not public.has_active_pass(v_uid);

  select nickname into v_nick from public.sessions where user_id = v_uid;
  return v_nick;
end $$;

revoke execute on function public.is_random_nickname(text) from public, anon;
grant execute on function public.is_random_nickname(text) to authenticated, service_role;
revoke execute on function public.random_nickname() from public, anon, authenticated;
grant execute on function public.random_nickname() to service_role;
revoke execute on function public.assert_nickname_allowed(uuid, text) from public, anon, authenticated;
grant execute on function public.assert_nickname_allowed(uuid, text) to service_role;
revoke execute on function public.reset_expired_custom_nicknames() from public, anon, authenticated;
grant execute on function public.reset_expired_custom_nicknames() to service_role;
revoke execute on function public.update_nickname(text) from public, anon;
grant execute on function public.update_nickname(text) to authenticated, service_role;
revoke execute on function public.create_session(text, boolean, text, text) from public, anon;
grant execute on function public.create_session(text, boolean, text, text) to authenticated, service_role;
revoke execute on function public.sync_my_nickname() from public, anon;
grant execute on function public.sync_my_nickname() to authenticated, service_role;

select cron.schedule(
  'rt-reset-expired-nicknames',
  '* * * * *',
  $cron$ select public.reset_expired_custom_nicknames(); $cron$
);
