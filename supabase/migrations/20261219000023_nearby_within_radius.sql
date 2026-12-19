-- =============================================================
-- rt: nearby_users only returns people inside the radius.
--
-- Migration 16 also listed everyone waiting in the random queue,
-- with no distance filter and with coordinates near (0, 0) when they
-- had no location, so a 3 km search could show people "~8,749 km" away
-- in the ocean. Queue users who share a location already appear through
-- the location branch, so the extra branch is dropped.
-- =============================================================

create or replace function public.nearby_users(
  p_lat      double precision,
  p_lng      double precision,
  p_radius_m integer default 3000
)
returns table (
  user_id      uuid,
  nickname     text,
  lat          double precision,
  lng          double precision,
  distance_m   integer,
  available    boolean,
  country      text,
  city         text,
  has_pass     boolean,
  avatar_frame text,
  pin_color    text
)
language sql
stable
security definer
set search_path = public, extensions
as $$
  with params as (
    select
      (select auth.uid()) as me,
      least(
        greatest(coalesce(p_radius_m, 3000), 100),
        case when public.has_active_pass((select auth.uid())) then 100000 else 50000 end
      ) as radius_m,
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
      end as lng,
      public.has_active_pass(user_id) as has_pass,
      public.effective_cosmetics(user_id)->>'avatar_frame' as avatar_frame,
      public.effective_cosmetics(user_id)->>'pin_color' as pin_color
    from loc_raw
  )
  select
    user_id,
    nickname,
    lat,
    lng,
    (round(ST_Distance(ST_MakePoint(lng, lat)::geography, (select me_point from params)) / 25.0) * 25)::integer
      as distance_m,
    not exists (
      select 1 from public.matches m
      where m.status = 'active'
        and (m.user_one = user_id or m.user_two = user_id)
    ) as available,
    country,
    city,
    has_pass,
    avatar_frame,
    pin_color
  from loc_obf
  order by distance_m;
$$;

revoke execute on function public.nearby_users(double precision, double precision, integer) from public, anon;
grant execute on function public.nearby_users(double precision, double precision, integer) to authenticated, service_role;
