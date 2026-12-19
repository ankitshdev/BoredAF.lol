-- =============================================================
-- rt: open random pool + online roster
--
-- * Random matchmaking no longer gates on the Nearby/Random
--   presence toggles: anyone with a fresh, age-confirmed session
--   who is not already in a conversation can join the queue or
--   be matched. (Busy people's Say Hi still queues, unchanged.)
-- * New online_users() RPC powers the home "Online now" roster:
--   nicknames + whether they are in a chat. Never locations —
--   people with location turned off still appear here.
-- =============================================================

-- -------------------------------------------------------------
-- join_random_queue: open pool (no random_chat_enabled gate)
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
  order by q.queued_at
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
-- online_users: the home roster (nicknames only, never positions)
-- -------------------------------------------------------------
create or replace function public.online_users()
returns table (
  user_id  uuid,
  nickname text,
  in_chat  boolean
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
    ) as in_chat
  from public.sessions s
  where s.is_active
    and s.age_confirmed
    and s.last_seen_at > now() - interval '90 seconds'
    and s.user_id <> (select auth.uid())
  order by s.last_seen_at desc
  limit 50;
$$;

-- -------------------------------------------------------------
-- grants for the new function
-- -------------------------------------------------------------
revoke execute on function public.online_users() from public, anon;
grant execute on function public.online_users() to authenticated, service_role;