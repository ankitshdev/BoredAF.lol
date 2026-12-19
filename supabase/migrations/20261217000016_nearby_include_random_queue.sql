-- =============================================================
-- rt: nearby discovery now includes random-chat queue users
--   when they are not in an active conversation.
--
-- Changes:
--   1. join_random_queue() sets nearby_enabled = true in presence
--      so these users appear on the nearby map.
--   2. nearby_users() gains a second candidates source from match_queue
--      for users who are queued for random chat but free (no active match).
--   3. Both candidate sources produce the same column set; obfuscated coords
--      for queue users are derived from user_id alone (deterministic ~200m jitter).
-- =============================================================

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
  v_req_id     uuid;
  v_sender     uuid;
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

  -- Serialize all matchmaking attempts so pairing is atomic.
  perform pg_advisory_xact_lock(hashtext('rt_random_matchmaking'));

  -- Nearby beats random: someone on the map already said Hi? The
  -- caller is now opting into random chat, so connect them with the
  -- oldest still-valid pending request right away (no popup needed).
  select cr.id, cr.sender_id
    into v_req_id, v_sender
  from public.chat_requests cr
  join public.sessions s
    on s.user_id = cr.sender_id
   and s.is_active
   and s.age_confirmed
   and s.last_seen_at > now() - interval '90 seconds'
  where cr.recipient_id = v_me
    and cr.status = 'pending'
    and cr.expires_at > now()
    and not exists (
      select 1 from public.matches m
      where m.status = 'active'
        and (m.user_one = cr.sender_id or m.user_two = cr.sender_id)
    )
    and not exists (
      select 1 from public.blocks b
      where (b.blocker_id = v_me and b.blocked_id = cr.sender_id)
         or (b.blocker_id = cr.sender_id and b.blocked_id = v_me)
    )
  order by cr.created_at asc
  limit 1
  for update of cr skip locked;

  if v_sender is not null then
    insert into public.matches (user_one, user_two, match_type)
    values (least(v_me, v_sender), greatest(v_me, v_sender), 'nearby')
    returning id into v_match_id;

    update public.chat_requests
    set status = 'accepted', match_id = v_match_id
    where id = v_req_id;

    -- One conversation at a time: clear other pending requests.
    update public.chat_requests
    set status = 'expired'
    where status = 'pending'
      and id <> v_req_id
      and (
        sender_id in (v_me, v_sender)
        or recipient_id in (v_me, v_sender)
      );

    delete from public.match_queue
    where user_id in (v_me, v_sender);

    -- Set nearby_enabled = true so this user appears on the map
    -- after the conversation ends (the app is the location consent).
    perform public.set_presence(true, true);

    return jsonb_build_object('matched', true, 'match_id', v_match_id);
  end if;

  select s.country into v_my_country
  from public.sessions s
  where s.user_id = v_me;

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

  -- User is added to the random chat queue. Mark them as also
  -- discoverable nearby (the app is the location consent).
  insert into public.match_queue (user_id)
  values (v_me)
  on conflict (user_id) do nothing;

  -- Ensure nearby_enabled = true so this user appears on the map.
  perform public.set_presence(true, true);

  select queued_at into v_queued_at
  from public.match_queue
  where user_id = v_me;

  return jsonb_build_object('matched', false, 'queued_at', v_queued_at);
end $$;

-- -------------------------------------------------------------
-- Modified: nearby_users now also includes random-chat queue users
-- -------------------------------------------------------------
create or replace function public.nearby_users(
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
  -- Existing candidates: users with a stored location and nearby_enabled=true
  loc_raw as (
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
  loc_obf as (
    select
      user_id,
      nickname,
      country,
      city,
      case when raw_lat is not null then
        round(raw_lat::numeric, 3)::double precision
          + ((abs(hashtext(user_id::text || ':lat')) % 2001) - 1000)::double precision / 1000000.0
      else
        ((abs(hashtext(user_id::text || ':lat')) % 2001) - 1000)::double precision / 1000000.0
      end as lat,
      case when raw_lng is not null then
        round(raw_lng::numeric, 3)::double precision
          + ((abs(hashtext(user_id::text || ':lng')) % 2001) - 1000)::double precision / 1000000.0
      else
        ((abs(hashtext(user_id::text || ':lng')) % 2001) - 1000)::double precision / 1000000.0
      end as lng
    from loc_raw
  ),
  -- Additional candidates: random-chat queue users not in active matches.
  rc_candidates as (
    select
      q.user_id,
      s.nickname,
      s.country,
      s.city,
      -- Obfuscated lat/lng from user_id hash only (no raw location needed).
      ((abs(hashtext(q.user_id::text || ':lat')) % 2001) - 1000)::double precision / 1000000.0
        as lat,
      ((abs(hashtext(q.user_id::text || ':lng')) % 2001) - 1000)::double precision / 1000000.0
        as lng
    from public.match_queue q
    join public.sessions s on s.user_id = q.user_id
    join public.presence p on p.user_id = q.user_id
    where q.expires_at > now()
      and p.random_chat_enabled = true
      and not exists (
        select 1 from public.matches m
        where m.status = 'active'
          and (m.user_one = q.user_id or m.user_two = q.user_id)
      )
      and not exists (
        select 1 from public.blocks b
        where (b.blocker_id = (select me from params) and b.blocked_id = q.user_id)
           or (b.blocker_id = q.user_id and b.blocked_id = (select me from params))
      )
  )
select
  user_id,
  nickname,
  lat,
  lng,
  case when user_id in (select user_id from loc_raw) then
    (round(ST_Distance(ST_MakePoint(lng, lat)::geography, (select me_point from params)) / 25.0) * 25)::integer
  else
    (round(ST_Distance(ST_MakePoint(lng, lat)::geography, (select me_point from params)) / 25.0) * 25)::integer
  end as distance_m,
  not exists (
    select 1 from public.matches m
    where m.status = 'active'
      and (m.user_one = user_id or m.user_two = user_id)
  ) as available,
  country,
  city
from (
  select * from loc_obf
  union all
  select * from rc_candidates
) combined;
$$;

-- -------------------------------------------------------------
-- grants (recreated with CREATE OR REPLACE, keep explicit)
-- -------------------------------------------------------------
revoke execute on function public.join_random_queue() from public, anon;
grant execute on function public.join_random_queue() to authenticated, service_role;

revoke execute on function public.nearby_users(double precision, double precision, integer) from public, anon;
grant execute on function public.nearby_users(double precision, double precision, integer) to authenticated, service_role;
