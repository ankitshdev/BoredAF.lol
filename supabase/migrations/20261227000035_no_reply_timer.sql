-- Chats no longer close after 1 or 3 minutes without a reply.

create or replace function public.heartbeat()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;
  update public.sessions
  set last_seen_at = now()
  where user_id = v_uid
    and is_active;
  update public.presence
  set updated_at = now()
  where user_id = v_uid;

  -- Close conversations nobody is in any more: someone has been offline for
  -- 90 seconds, or there has been no message for 30 minutes.
  with ended as (
    update public.matches
    set status = 'ended', ended_at = now()
    where status = 'active'
      and (
        exists (
          select 1 from public.sessions s
          where s.user_id in (matches.user_one, matches.user_two)
            and s.last_seen_at < now() - interval '90 seconds'
        )
        or coalesce(
          (select max(msg.created_at)
             from public.messages msg
            where msg.conversation_id = matches.id),
          matches.created_at
        ) < now() - interval '30 minutes'
      )
    returning id, user_one, user_two
  )
  update public.chat_requests cr
  set status = 'cancelled'
  where cr.status = 'pending'
    and exists (
      select 1 from ended e
      where cr.sender_id in (e.user_one, e.user_two)
        and cr.recipient_id in (e.user_one, e.user_two)
    );
end $$;

-- Open pages from before this change still read idle_timeout_seconds.
create or replace function public.get_chat_partner(p_match_id uuid)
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
    end as lng,
    public.has_active_pass(s.user_id) as has_pass,
    public.effective_cosmetics(s.user_id)->>'avatar_frame' as avatar_frame,
    public.effective_cosmetics(s.user_id)->>'pin_color' as pin_color,
    1800 as idle_timeout_seconds,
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
