-- =============================================================
-- rt: region labels need obfuscated coordinates everywhere
--
-- Setup no longer asks "Where are you from?", so sessions.country/city
-- are normally null. Every surface that shows a region label therefore
-- needs the person's obfuscated coordinates for the keyless reverse
-- geocode fallback:
--   * get_chat_partner(): chat header partner profile + coords,
--     visible only to participants of the match.
--   * list_pending_chat_requests(): sender coords in the queue modal.
-- Coordinates use the same ~100-200 m obfuscation as the map/roster.
-- =============================================================

create or replace function public.get_chat_partner(p_match_id uuid)
returns table (
  user_id  uuid,
  nickname text,
  country  text,
  city     text,
  lat      double precision,
  lng      double precision
)
language sql
stable
security definer
set search_path = public, extensions
as $$
  with me as (
    select
      case
        when m.user_one = (select auth.uid()) then m.user_two
        when m.user_two = (select auth.uid()) then m.user_one
      end as partner_id
    from public.matches m
    where m.id = p_match_id
      and (m.user_one = (select auth.uid()) or m.user_two = (select auth.uid()))
  )
  select
    s.user_id,
    s.nickname,
    s.country,
    s.city,
    case when l.user_id is not null then
      round(st_y(l.position::geometry)::numeric, 3)::double precision
        + ((abs(hashtext(s.user_id::text || ':lat')) % 2001) - 1000)::double precision / 1000000.0
    end as lat,
    case when l.user_id is not null then
      round(st_x(l.position::geometry)::numeric, 3)::double precision
        + ((abs(hashtext(s.user_id::text || ':lng')) % 2001) - 1000)::double precision / 1000000.0
    end as lng
  from me
  join public.sessions s on s.user_id = me.partner_id
  left join public.locations l
    on l.user_id = me.partner_id
   and l.updated_at > now() - interval '10 minutes';
$$;

revoke execute on function public.get_chat_partner(uuid) from public, anon;
grant execute on function public.get_chat_partner(uuid) to authenticated, service_role;

drop function if exists public.list_pending_chat_requests();

create function public.list_pending_chat_requests()
returns table (
  id         uuid,
  sender_id  uuid,
  nickname   text,
  created_at timestamptz,
  expires_at timestamptz,
  country    text,
  city       text,
  lat        double precision,
  lng        double precision
)
language sql
stable
security definer
set search_path = public, extensions
as $$
  select
    cr.id,
    cr.sender_id,
    s.nickname,
    cr.created_at,
    cr.expires_at,
    s.country,
    s.city,
    case when l.user_id is not null then
      round(st_y(l.position::geometry)::numeric, 3)::double precision
        + ((abs(hashtext(s.user_id::text || ':lat')) % 2001) - 1000)::double precision / 1000000.0
    end as lat,
    case when l.user_id is not null then
      round(st_x(l.position::geometry)::numeric, 3)::double precision
        + ((abs(hashtext(s.user_id::text || ':lng')) % 2001) - 1000)::double precision / 1000000.0
    end as lng
  from public.chat_requests cr
  join public.sessions s on s.user_id = cr.sender_id
  left join public.locations l
    on l.user_id = cr.sender_id
   and l.updated_at > now() - interval '10 minutes'
  where cr.recipient_id = (select auth.uid())
    and cr.status = 'pending'
    and cr.expires_at > now()
  order by cr.created_at asc, cr.id asc
  limit 50;
$$;

revoke execute on function public.list_pending_chat_requests() from public, anon;
grant execute on function public.list_pending_chat_requests() to authenticated, service_role;
