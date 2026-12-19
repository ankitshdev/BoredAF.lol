-- =============================================================
-- rt: queue Say Hi requests for busy people
--
-- Behaviour:
--   * A person who is already in a conversation stays discoverable
--     and contactable. Say Hi is queued for them instead of being
--     rejected because they are "not available".
--   * A request goes away if nobody responds within 1 minute; the
--     countdown starts the moment it is sent.
--   * Recipients get an ordered notification queue (list RPC + the
--     realtime chat_requests subscription already in place).
--   * Accepting a request still requires both people to be free;
--     accepting while busy keeps the request queued (until it
--     expires).
--   * Accepting a request (or matching in random chat) expires all
--     other pending requests involving either participant, so a
--     person only ever has one active conversation and one queue.
--   * Senders can cancel a request they are still waiting on.
-- =============================================================

alter table public.chat_requests
  alter column expires_at set default now() + interval '1 minute';

-- -------------------------------------------------------------
-- nearby discovery now reports whether a person is currently
-- free (available) or busy in an active conversation. Busy people
-- remain listed because Say Hi can be queued for them.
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
  available  boolean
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
    ) as available
  from obfuscated o
  order by distance_m
  limit 100;
$$;

-- -------------------------------------------------------------
-- send_chat_request: busy recipients are allowed (request waits in
-- their queue). Fresh, age-confirmed, nearby-enabled recipients are
-- still required, as are blocks and the rate limits.
-- -------------------------------------------------------------
create or replace function public.send_chat_request(p_recipient_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_id uuid;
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

  insert into public.chat_requests (sender_id, recipient_id, expires_at)
  values (v_me, p_recipient_id, now() + interval '1 minute')
  on conflict (sender_id, recipient_id) where status = 'pending' do nothing
  returning id into v_id;

  if v_id is null then
    raise exception 'You already sent this person a request. Wait for their reply.' using errcode = 'P0001';
  end if;

  return v_id;
end $$;

-- -------------------------------------------------------------
-- respond_chat_request: accepting when busy leaves the request
-- queued (it can be answered once the conversation ends). Accepting
-- expires all other pending requests involving either person.
-- -------------------------------------------------------------
create or replace function public.respond_chat_request(p_request_id uuid, p_accept boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me       uuid := auth.uid();
  v_req      public.chat_requests%rowtype;
  v_match_id uuid;
begin
  if v_me is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;

  select * into v_req
  from public.chat_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Request not found.' using errcode = 'P0001';
  end if;
  if v_req.recipient_id <> v_me then
    raise exception 'This request is not addressed to you.' using errcode = '42501';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'This request is no longer pending.' using errcode = 'P0001';
  end if;
  if v_req.expires_at < now() then
    update public.chat_requests set status = 'expired' where id = p_request_id;
    raise exception 'This request has expired.' using errcode = 'P0001';
  end if;

  if not p_accept then
    update public.chat_requests set status = 'declined' where id = p_request_id;
    return null;
  end if;

  perform public.assert_active_session(v_me);

  -- Busy recipient: leave the request pending in the queue; if they
  -- free up before it expires (1 minute) they can still accept.
  if exists (
    select 1 from public.matches m
    where m.status = 'active' and (m.user_one = v_me or m.user_two = v_me)
  ) then
    raise exception 'You are already in a conversation. End it first, then accept — this request will stay queued.'
      using errcode = 'P0001';
  end if;

  -- The sender started a conversation elsewhere in the meantime.
  if exists (
    select 1 from public.matches m
    where m.status = 'active'
      and (m.user_one = v_req.sender_id or m.user_two = v_req.sender_id)
  ) then
    update public.chat_requests set status = 'expired' where id = p_request_id;
    raise exception 'This person is already in a conversation.' using errcode = 'P0001';
  end if;

  insert into public.matches (user_one, user_two, match_type)
  values (least(v_me, v_req.sender_id), greatest(v_me, v_req.sender_id), 'nearby')
  returning id into v_match_id;

  update public.chat_requests
  set status = 'accepted', match_id = v_match_id
  where id = p_request_id;

  -- One conversation at a time: clear both people's queued requests.
  update public.chat_requests
  set status = 'expired'
  where status = 'pending'
    and id <> p_request_id
    and (
      sender_id in (v_me, v_req.sender_id)
      or recipient_id in (v_me, v_req.sender_id)
    );

  return v_match_id;
end $$;

-- -------------------------------------------------------------
-- join_random_queue: when a random match is created, clear pending
-- Say Hi requests involving either participant.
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

  if not exists (
    select 1 from public.presence where user_id = v_me and random_chat_enabled
  ) then
    raise exception 'Random chat is turned off in your settings.' using errcode = 'P0001';
  end if;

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
  join public.presence p
    on p.user_id = q.user_id
   and p.random_chat_enabled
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
-- recipient notification queue (oldest pending request first)
-- -------------------------------------------------------------
create or replace function public.list_pending_chat_requests()
returns table (
  id         uuid,
  sender_id  uuid,
  nickname   text,
  created_at timestamptz,
  expires_at timestamptz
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
    cr.expires_at
  from public.chat_requests cr
  join public.sessions s on s.user_id = cr.sender_id
  where cr.recipient_id = (select auth.uid())
    and cr.status = 'pending'
    and cr.expires_at > now()
  order by cr.created_at asc, cr.id asc
  limit 50;
$$;

-- -------------------------------------------------------------
-- sender can withdraw a still-pending request ("Never mind")
-- -------------------------------------------------------------
create or replace function public.cancel_chat_request(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;

  update public.chat_requests
  set status = 'cancelled'
  where id = p_request_id
    and sender_id = v_me
    and status = 'pending';

  if not found then
    raise exception 'This request is no longer pending.' using errcode = 'P0001';
  end if;
end $$;

-- -------------------------------------------------------------
-- end_conversation: only cancels requests between the pair
-- themselves. Queued Say Hi requests from third parties survive
-- the conversation ending, so the recipient's queue stays intact
-- and can be answered once they are free.
-- -------------------------------------------------------------
create or replace function public.end_conversation(p_match_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;

  update public.matches
  set status = 'ended', ended_at = now()
  where id = p_match_id
    and status = 'active'
    and (user_one = v_me or user_two = v_me);

  update public.chat_requests cr
  set status = 'cancelled'
  where cr.status = 'pending'
    and exists (
      select 1 from public.matches m
      where m.id = p_match_id
        and cr.sender_id in (m.user_one, m.user_two)
        and cr.recipient_id in (m.user_one, m.user_two)
    );
end $$;

-- -------------------------------------------------------------
-- explicit grants for the dropped/recreated and new functions
-- -------------------------------------------------------------
revoke execute on function public.nearby_users(double precision, double precision, integer) from public, anon;
grant execute on function public.nearby_users(double precision, double precision, integer) to authenticated, service_role;

revoke execute on function public.list_pending_chat_requests() from public, anon;
grant execute on function public.list_pending_chat_requests() to authenticated, service_role;

revoke execute on function public.cancel_chat_request(uuid) from public, anon;
grant execute on function public.cancel_chat_request(uuid) to authenticated, service_role;
