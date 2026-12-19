-- =============================================================
-- rt: self-declared region + same-country random preference
--
-- * sessions.country / sessions.city: optional, self-declared at
--   setup. Shown under names everywhere — "country if from a
--   different country, city if from the same one". People who
--   skip the fields can still get a label from their obfuscated
--   nearby coordinates via a keyless client-side reverse geocode.
-- * create_session() accepts the optional region (replaces the
--   two-argument version).
-- * nearby_users() / online_users() / list_pending_chat_requests()
--   return the self-declared region (return type changes, so the
--   functions are dropped + recreated and re-granted).
-- * join_random_queue() prefers same-country candidates and falls
--   back to the worldwide pool.
-- =============================================================

alter table public.sessions
  add column country text
    check (country is null or char_length(btrim(country)) between 2 and 64),
  add column city text
    check (city is null or char_length(btrim(city)) between 1 and 64);

-- -------------------------------------------------------------
-- create_session with optional region
-- -------------------------------------------------------------
drop function if exists public.create_session(text, boolean);

create function public.create_session(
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
  if v_nick !~ '^[A-Za-z0-9 ._\-]{2,24}$' then
    raise exception 'Nickname must be 2-24 characters using letters, numbers, spaces, dots, dashes or underscores.'
      using errcode = 'P0001';
  end if;

  insert into public.sessions (user_id, nickname, age_confirmed, is_active, last_seen_at, country, city)
  values (v_uid, v_nick, true, true, now(), v_country, v_city)
  on conflict (user_id) do update
    set nickname     = excluded.nickname,
        is_active    = true,
        age_confirmed = true,
        last_seen_at = now(),
        country      = coalesce(excluded.country, public.sessions.country),
        city         = coalesce(excluded.city, public.sessions.city);

  insert into public.presence (user_id)
  values (v_uid)
  on conflict (user_id) do nothing;
end $$;

-- -------------------------------------------------------------
-- nearby_users: add self-declared region
-- -------------------------------------------------------------
drop function if exists public.nearby_users(double precision, double precision, integer);

create function public.nearby_users(
  p_lat      double precision,
  p_lng      double precision,
  p_radius_m integer default 3000
)
returns table (
  user_id    uuid,
  nickname   text,
  lat        double precision,
  lng        double precision,
  distance_m integer,
  available  boolean,
  country    text,
  city       text
)
language sql
stable
security definer
set search_path = public, extensions
as $$
  with params as (
    select
      (select auth.uid()) as me,
      least(greatest(coalesce(p_radius_m, 3000), 100), 50000) as radius_m,
      case
        when p_lat is null or p_lng is null
          or p_lat < -90 or p_lat > 90 or p_lng < -180 or p_lng > 180
        then null
        else ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography
      end as me_point
  ),
  caller as (
    select 1
    from public.sessions s, params
    where s.user_id = params.me
      and s.is_active
      and s.age_confirmed
      and s.last_seen_at > now() - interval '2 minutes'
  ),
  candidates as (
    select
      l.user_id,
      s.nickname,
      s.country,
      s.city,
      ST_X(l.position::geometry) as raw_lng,
      ST_Y(l.position::geometry) as raw_lat
    from public.locations l
    join params
      on ST_DWithin(l.position, params.me_point, params.radius_m)
    join public.sessions s
      on s.user_id = l.user_id
     and s.is_active
     and s.age_confirmed
     and s.last_seen_at > now() - interval '90 seconds'
    join public.presence p
      on p.user_id = l.user_id
     and p.nearby_enabled
    cross join caller
    where l.updated_at > now() - interval '10 minutes'
      and l.user_id <> (select me from params)
      and not exists (
        select 1 from public.blocks b
        where (b.blocker_id = (select me from params) and b.blocked_id = l.user_id)
           or (b.blocker_id = l.user_id and b.blocked_id = (select me from params))
      )
  ),
  obfuscated as (
    select
      c.user_id,
      c.nickname,
      c.country,
      c.city,
      round(c.raw_lat::numeric, 3)::double precision
        + ((abs(hashtext(c.user_id::text || ':lat')) % 2001) - 1000)::double precision / 1000000.0
        as lat,
      round(c.raw_lng::numeric, 3)::double precision
        + ((abs(hashtext(c.user_id::text || ':lng')) % 2001) - 1000)::double precision / 1000000.0
        as lng
    from candidates c
  )
  select
    o.user_id,
    o.nickname,
    o.lat,
    o.lng,
    (round(ST_Distance(ST_MakePoint(o.lng, o.lat)::geography, (select me_point from params)) / 25.0) * 25)::integer
      as distance_m,
    not exists (
      select 1 from public.matches m
      where m.status = 'active'
        and (m.user_one = o.user_id or m.user_two = o.user_id)
    ) as available,
    o.country,
    o.city
  from obfuscated o
  order by distance_m
  limit 100;
$$;

-- -------------------------------------------------------------
-- join_random_queue: prefer same country, fall back worldwide
-- -------------------------------------------------------------
create or replace function public.join_random_queue()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me         uuid := auth.uid();
  v_candidate  uuid;
  v_match_id   uuid;
  v_queued_at  timestamptz;
  v_my_country text;
begin
  if v_me is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;
  perform public.assert_active_session(v_me);

  if exists (
    select 1 from public.matches m
    where m.status = 'active' and (m.user_one = v_me or m.user_two = v_me)
  ) then
    raise exception 'You are already in a conversation. End it first.' using errcode = 'P0001';
  end if;

  select s.country into v_my_country
  from public.sessions s
  where s.user_id = v_me;

  -- Serialize all matchmaking attempts so pairing is atomic.
  perform pg_advisory_xact_lock(hashtext('rt_random_matchmaking'));

  -- Same-country people first, then the worldwide pool (oldest first).
  select q.user_id into v_candidate
  from public.match_queue q
  join public.sessions s
    on s.user_id = q.user_id
   and s.is_active
   and s.age_confirmed
   and s.last_seen_at > now() - interval '90 seconds'
  where q.user_id <> v_me
    and q.expires_at > now()
    and not exists (
      select 1 from public.matches m
      where m.status = 'active'
        and (m.user_one = q.user_id or m.user_two = q.user_id)
    )
    and not exists (
      select 1 from public.blocks b
      where (b.blocker_id = v_me and b.blocked_id = q.user_id)
         or (b.blocker_id = q.user_id and b.blocked_id = v_me)
    )
    and not exists (
      select 1 from public.matches m
      where m.status = 'ended'
        and m.ended_at > now() - interval '2 minutes'
        and m.user_one = least(v_me, q.user_id)
        and m.user_two = greatest(v_me, q.user_id)
    )
  order by
    case
      when v_my_country is not null
        and s.country is not null
        and lower(s.country) = lower(v_my_country)
      then 0
      else 1
    end,
    q.queued_at
  limit 1
  for update of q skip locked;

  if v_candidate is not null then
    insert into public.matches (user_one, user_two, match_type)
    values (least(v_me, v_candidate), greatest(v_me, v_candidate), 'random')
    returning id into v_match_id;

    delete from public.match_queue where user_id = v_me;
    delete from public.match_queue where user_id = v_candidate;

    -- One conversation at a time: clear both people's queued requests.
    update public.chat_requests
    set status = 'expired'
    where status = 'pending'
      and (
        sender_id in (v_me, v_candidate)
        or recipient_id in (v_me, v_candidate)
      );

    return jsonb_build_object('matched', true, 'match_id', v_match_id);
  end if;

  insert into public.match_queue (user_id)
  values (v_me)
  on conflict (user_id) do nothing;

  select queued_at into v_queued_at
  from public.match_queue
  where user_id = v_me;

  return jsonb_build_object('matched', false, 'queued_at', v_queued_at);
end $$;

-- -------------------------------------------------------------
-- online_users: roster with self-declared region
-- -------------------------------------------------------------
drop function if exists public.online_users();

create function public.online_users()
returns table (
  user_id  uuid,
  nickname text,
  in_chat  boolean,
  country  text,
  city     text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    s.user_id,
    s.nickname,
    exists (
      select 1 from public.matches m
      where m.status = 'active'
        and (m.user_one = s.user_id or m.user_two = s.user_id)
    ) as in_chat,
    s.country,
    s.city
  from public.sessions s
  where s.is_active
    and s.age_confirmed
    and s.last_seen_at > now() - interval '90 seconds'
    and s.user_id <> (select auth.uid())
  order by s.last_seen_at desc
  limit 50;
$$;

-- -------------------------------------------------------------
-- list_pending_chat_requests: sender region for the queue modal
-- -------------------------------------------------------------
drop function if exists public.list_pending_chat_requests();

create function public.list_pending_chat_requests()
returns table (
  id         uuid,
  sender_id  uuid,
  nickname   text,
  created_at timestamptz,
  expires_at timestamptz,
  country    text,
  city       text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    cr.id,
    cr.sender_id,
    s.nickname,
    cr.created_at,
    cr.expires_at,
    s.country,
    s.city
  from public.chat_requests cr
  join public.sessions s on s.user_id = cr.sender_id
  where cr.recipient_id = (select auth.uid())
    and cr.status = 'pending'
    and cr.expires_at > now()
  order by cr.created_at asc, cr.id asc
  limit 50;
$$;

-- -------------------------------------------------------------
-- grants for the dropped/recreated functions
-- -------------------------------------------------------------
revoke execute on function public.create_session(text, boolean, text, text) from public, anon;
grant execute on function public.create_session(text, boolean, text, text) to authenticated, service_role;

revoke execute on function public.nearby_users(double precision, double precision, integer) from public, anon;
grant execute on function public.nearby_users(double precision, double precision, integer) to authenticated, service_role;

revoke execute on function public.online_users() from public, anon;
grant execute on function public.online_users() to authenticated, service_role;

revoke execute on function public.list_pending_chat_requests() from public, anon;
grant execute on function public.list_pending_chat_requests() to authenticated, service_role;