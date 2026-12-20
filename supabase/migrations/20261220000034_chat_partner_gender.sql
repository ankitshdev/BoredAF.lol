-- =============================================================
-- get_chat_partner also returns the partner's self-declared gender
-- (girl / boy / null = not disclosed) for the chat header.
-- Same body as 20261219000025 plus the gender column; the return
-- type changes, so the function is dropped and recreated.
-- =============================================================

drop function if exists public.get_chat_partner(uuid);

create function public.get_chat_partner(p_match_id uuid)
returns table (
  user_id              uuid,
  nickname             text,
  country              text,
  city                 text,
  lat                  double precision,
  lng                  double precision,
  has_pass             boolean,
  avatar_frame         text,
  pin_color            text,
  idle_timeout_seconds integer,
  distance_m           integer,
  gender               text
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
      end as partner_id,
      public.has_active_pass(m.user_one)
        or public.has_active_pass(m.user_two) as extended_idle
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
    end as lng,
    public.has_active_pass(s.user_id) as has_pass,
    public.effective_cosmetics(s.user_id)->>'avatar_frame' as avatar_frame,
    public.effective_cosmetics(s.user_id)->>'pin_color' as pin_color,
    case when me.extended_idle then 180 else 60 end as idle_timeout_seconds,
    -- Same as nearby_users: my position to their obfuscated point, 25 m steps.
    case when l.user_id is not null and my_loc.position is not null then
      (round(ST_Distance(
        ST_MakePoint(
          round(st_x(l.position::geometry)::numeric, 3)::double precision
            + ((abs(hashtext(s.user_id::text || ':lng')) % 2001) - 1000)::double precision / 1000000.0,
          round(st_y(l.position::geometry)::numeric, 3)::double precision
            + ((abs(hashtext(s.user_id::text || ':lat')) % 2001) - 1000)::double precision / 1000000.0
        )::geography,
        my_loc.position
      ) / 25.0) * 25)::integer
    end as distance_m,
    s.gender
  from me
  join public.sessions s on s.user_id = me.partner_id
  left join public.locations l
    on l.user_id = me.partner_id
   and l.updated_at > now() - interval '1 hour'
  left join public.locations my_loc
    on my_loc.user_id = (select auth.uid())
   and my_loc.updated_at > now() - interval '1 hour';
$$;


revoke execute on function public.get_chat_partner(uuid) from public, anon;
grant execute on function public.get_chat_partner(uuid) to authenticated, service_role;
