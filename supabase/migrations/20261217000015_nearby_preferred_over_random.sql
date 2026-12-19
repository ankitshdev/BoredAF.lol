-- =============================================================
-- rt: nearby Say Hi is preferred over random chat
--
-- Rules:
--   * Both people on Nearby: Say Hi shows the normal accept popup
--     on the recipient (unchanged).
--   * One person sends a Say Hi request, the other is opted into
--     Random Chat (queued): they connect immediately without an
--     accept popup — the receiver already opted into meeting a
--     stranger, and the nearby request takes priority.
--   * Both in the random queue: they match as usual, as fast as
--     possible.
--
-- Two entry points cover the race in both directions:
--   * join_random_queue(): before looking at the random pool, the
--     caller auto-accepts their oldest valid incoming Say Hi.
--   * send_chat_request(): if the recipient is sitting in the random
--     queue right now (and the sender is free), auto-accept the
--     request into a 'nearby' match immediately.
-- Both take the same advisory lock as random matchmaking so a person
-- can never end up in two conversations, and joining the random queue
-- never fires between the check and the match.
-- =============================================================

create or replace function public.send_chat_request(p_recipient_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me       uuid := auth.uid();
  v_id       uuid;
  v_match_id uuid;
begin
  if v_me is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;
  perform public.assert_active_session(v_me);

  if p_recipient_id is null or p_recipient_id = v_me then
    raise exception 'Invalid recipient.' using errcode = 'P0001';
  end if;

  -- Expire old pending requests for this pair so the partial unique
  -- index does not block a fresh request.
  update public.chat_requests
  set status = 'expired'
  where sender_id = v_me
    and recipient_id = p_recipient_id
    and status = 'pending'
    and expires_at <= now();

  if not exists (
    select 1 from public.presence where user_id = v_me and nearby_enabled
  ) then
    raise exception 'Turn on nearby visibility to send chat requests.' using errcode = 'P0001';
  end if;

  -- Recipient must be real and discoverable. Being in an active
  -- conversation does NOT block this — the request can queue.
  if not exists (
    select 1
    from public.sessions s
    join public.presence p on p.user_id = s.user_id
    where s.user_id = p_recipient_id
      and s.is_active
      and s.age_confirmed
      and s.last_seen_at > now() - interval '90 seconds'
      and p.nearby_enabled
  ) then
    raise exception 'This person is not available right now.' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.blocks b
    where (b.blocker_id = v_me and b.blocked_id = p_recipient_id)
       or (b.blocker_id = p_recipient_id and b.blocked_id = v_me)
  ) then
    raise exception 'Chat requests are not available with this person.' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.chat_requests cr
    where cr.status = 'pending'
      and cr.sender_id = v_me
      and cr.recipient_id = p_recipient_id
      and cr.expires_at > now()
  ) then
    raise exception 'You already sent this person a request. Wait for their reply.' using errcode = 'P0001';
  end if;

  if (
    select count(*) from public.chat_requests
    where sender_id = v_me and created_at > now() - interval '2 minutes'
  ) >= 5 then
    raise exception 'Too many requests. Please wait a moment.' using errcode = 'P0001';
  end if;

  if (
    select count(*) from public.chat_requests
    where sender_id = v_me and status = 'pending' and expires_at > now()
  ) >= 3 then
    raise exception 'You have too many pending requests. Wait for them to resolve.' using errcode = 'P0001';
  end if;

  -- Serialize with random matchmaking / auto-accept so one person can
  -- never end up in two active conversations.
  perform pg_advisory_xact_lock(hashtext('rt_random_matchmaking'));

  -- Nearby beats random: if the recipient is currently in the random
  -- queue, they have opted into meeting a stranger — connect now with
  -- no accept popup, provided the sender is free and the recipient is
  -- not already in a conversation.
  if exists (
    select 1 from public.match_queue q
    where q.user_id = p_recipient_id
      and q.expires_at > now()
  )
  and not exists (
    select 1 from public.matches m
    where m.status = 'active'
      and (m.user_one = p_recipient_id or m.user_two = p_recipient_id)
  )
  and not exists (
    select 1 from public.matches m
    where m.status = 'active'
      and (m.user_one = v_me or m.user_two = v_me)
  ) then
    delete from public.match_queue
    where user_id in (v_me, p_recipient_id);

    insert into public.matches (user_one, user_two, match_type)
    values (least(v_me, p_recipient_id), greatest(v_me, p_recipient_id), 'nearby')
    returning id into v_match_id;

    insert into public.chat_requests
      (sender_id, recipient_id, status, match_id, expires_at)
    values
      (v_me, p_recipient_id, 'accepted', v_match_id, now())
    returning id into v_id;

    -- One conversation at a time: clear any other queued requests
    -- involving either person.
    update public.chat_requests
    set status = 'expired'
    where status = 'pending'
      and id <> v_id
      and (
        sender_id in (v_me, p_recipient_id)
        or recipient_id in (v_me, p_recipient_id)
      );

    return v_id;
  end if;

  insert into public.chat_requests (sender_id, recipient_id, expires_at)
  values (v_me, p_recipient_id, now() + interval '1 minute')
  on conflict (sender_id, recipient_id) where status = 'pending' do nothing
  returning id into v_id;

  if v_id is null then
    raise exception 'You already sent this person a request. Wait for their reply.' using errcode = 'P0001';
  end if;

  return v_id;
end $$;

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

  insert into public.match_queue (user_id)
  values (v_me)
  on conflict (user_id) do nothing;

  select queued_at into v_queued_at
  from public.match_queue
  where user_id = v_me;

  return jsonb_build_object('matched', false, 'queued_at', v_queued_at);
end $$;

-- -------------------------------------------------------------
-- grants (recreated with CREATE OR REPLACE, keep explicit)
-- -------------------------------------------------------------
revoke execute on function public.send_chat_request(uuid) from public, anon;
grant execute on function public.send_chat_request(uuid) to authenticated, service_role;

revoke execute on function public.join_random_queue() from public, anon;
grant execute on function public.join_random_queue() to authenticated, service_role;
