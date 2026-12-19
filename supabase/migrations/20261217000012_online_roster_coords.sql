-- =============================================================
-- rt: online roster carries obfuscated coordinates
--
-- The home "Online now" card shows a city/country label per
-- person. Self-declared region wins; when it's missing (the field
-- is optional, and old sessions predate it) the client falls back
-- to reverse-geocoding the person's OBFUSCATED position — the same
-- ~100-200 m snapped+jittered coordinates nearby_users() returns,
-- never raw GPS. Users with location turned off have no
-- coordinates and get no label (unless they declare a region).
-- =============================================================

drop function if exists public.online_users();

create function public.online_users()
returns jsonb
language sql
stable
security definer
set search_path = public, extensions
as $$
  select jsonb_build_object(
    'total', (
      select count(*)
      from public.sessions s
      where s.is_active
        and s.age_confirmed
        and s.last_seen_at > now() - interval '90 seconds'
        and s.user_id <> (select auth.uid())
    ),
    'people', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'user_id', x.user_id,
            'nickname', x.nickname,
            'in_chat', x.in_chat,
            'country', x.country,
            'city', x.city,
            'lat', x.lat,
            'lng', x.lng
          )
          order by x.created_at desc
        ),
        '[]'::jsonb
      )
      from (
        select
          s.user_id,
          s.nickname,
          s.created_at,
          s.country,
          s.city,
          exists (
            select 1 from public.matches m
            where m.status = 'active'
              and (m.user_one = s.user_id or m.user_two = s.user_id)
          ) as in_chat,
          case when l.user_id is not null then
            round(st_y(l.position::geometry)::numeric, 3)::double precision
              + ((abs(hashtext(s.user_id::text || ':lat')) % 2001) - 1000)::double precision / 1000000.0
          end as lat,
          case when l.user_id is not null then
            round(st_x(l.position::geometry)::numeric, 3)::double precision
              + ((abs(hashtext(s.user_id::text || ':lng')) % 2001) - 1000)::double precision / 1000000.0
          end as lng
        from public.sessions s
        left join public.locations l
          on l.user_id = s.user_id
         and l.updated_at > now() - interval '10 minutes'
        where s.is_active
          and s.age_confirmed
          and s.last_seen_at > now() - interval '90 seconds'
          and s.user_id <> (select auth.uid())
        order by s.created_at desc
        limit 5
      ) x
    )
  );
$$;

-- -------------------------------------------------------------
-- grants
-- -------------------------------------------------------------
revoke execute on function public.online_users() from public, anon;
grant execute on function public.online_users() to authenticated, service_role;