-- =============================================================
-- rt: online roster shape — total count + 5 newest people
--
-- online_users() now returns jsonb:
--   { total:  <count of everyone online right now>,
--     people: [ up to 5 most recently joined online users
--               (user_id, nickname, in_chat, country, city) ] }
-- The home page shows the total as a header pill and lists the
-- newest five in the "Online now" card.
-- =============================================================

drop function if exists public.online_users();

create function public.online_users()
returns jsonb
language sql
stable
security definer
set search_path = ''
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
            'city', x.city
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
          ) as in_chat
        from public.sessions s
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