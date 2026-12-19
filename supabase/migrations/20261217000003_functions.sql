-- =============================================================
-- rt: server-side logic
--
-- Every rule that matters (availability, blocks, rate limits,
-- atomic pairing, location privacy) is enforced here in
-- SECURITY DEFINER functions. RLS alone never has to be trusted
-- with business logic; the browser never manipulates queues or
-- requests directly.
-- =============================================================

-- -------------------------------------------------------------
-- helpers
-- -------------------------------------------------------------

-- Raises if the given user does not have a fresh, active, age-confirmed session.
create or replace function public.assert_active_session(p_user_id uuid)
returns void
language plpgsql
stable
as $$
begin
  if p_user_id is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;
  if not exists (
    select 1
    from public.sessions s
    where s.user_id = p_user_id
      and s.is_active
      and s.age_confirmed
      and s.last_seen_at > now() - interval '2 minutes'
  ) then
    raise exception 'Session expired. Please reload the page to continue.' using errcode = 'P0001';
  end if;
end $$;

-- -------------------------------------------------------------
-- onboarding / session lifecycle
-- -------------------------------------------------------------

-- Creates (or reactivates) the app session for the anonymous auth user.
create or replace function public.create_session(p_nickname text, p_age_confirmed boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_nick text := btrim(coalesce(p_nickname, ''));
begin
  if v_uid is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;
  if p_age_confirmed is not true then
    raise exception 'Age confirmation (18+) is required.' using errcode = 'P0001';
  end if;
  if v_nick !~ '^[A-Za-z0-9 ._\-]{2,24}$' then
    raise exception 'Nickname must be 2-24 characters using letters, numbers, spaces, dots, dashes or underscores.'
      using errcode = 'P0001';
  end if;

  insert into public.sessions (user_id, nickname, age_confirmed, is_active, last_seen_at)
  values (v_uid, v_nick, true, true, now())
  on conflict (user_id) do update
    set nickname     = excluded.nickname,
        is_active    = true,
        age_confirmed = true,
        last_seen_at = now();

  insert into public.presence (user_id)
  values (v_uid)
  on conflict (user_id) do nothing;
end $$;

-- Changes the caller's nickname.
create or replace function public.update_nickname(p_nickname text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_nick text := btrim(coalesce(p_nickname, ''));
begin
  if v_uid is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;
  if v_nick !~ '^[A-Za-z0-9 ._\-]{2,24}$' then
    raise exception 'Nickname must be 2-24 characters using letters, numbers, spaces, dots, dashes or underscores.'
      using errcode = 'P0001';
  end if;

  update public.sessions
  set nickname = v_nick
  where user_id = v_uid;
end $$;

-- Client heartbeat: keeps the session "fresh" for discovery/matching.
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
end $$;

-- Availability toggles. Turning nearby visibility OFF deletes the
-- stored location immediately (privacy by default).
create or replace function public.set_presence(p_nearby boolean, p_random boolean)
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

  update public.presence
  set nearby_enabled      = coalesce(p_nearby, nearby_enabled),
      random_chat_enabled = coalesce(p_random, random_chat_enabled),
      updated_at          = now()
  where user_id = v_uid;

  if p_nearby is not true then
    delete from public.locations where user_id = v_uid;
  end if;
end $$;

-- -------------------------------------------------------------
-- location (PRIVATE table; only reachable through these functions)
-- -------------------------------------------------------------

-- Stores the caller's raw position. Refuses (and deletes any
-- stored position) when nearby visibility is off.
-- (search_path includes extensions for PostGIS types/functions.)
create or replace function public.update_location(p_lat double precision, p_lng double precision)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;
  if p_lat is null or p_lng is null
     or p_lat < -90 or p_lat > 90
     or p_lng < -180 or p_lng > 180 then
    raise exception 'Invalid coordinates.' using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.presence where user_id = v_uid and nearby_enabled
  ) then
    delete from public.locations where user_id = v_uid;
    return;
  end if;

  insert into public.locations (user_id, position, updated_at)
  values (v_uid, ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography, now())
  on conflict (user_id) do update
    set position   = excluded.position,
        updated_at = now();
end $$;

-- Nearby discovery.
--
-- PRIVACY: raw coordinates never leave this function. Returned
-- positions are snapped to a ~110 m grid and shifted by a
-- deterministic per-user jitter (up to ~110 m), and distances are
-- rounded to 25 m. Only users with an active session, fresh
-- heartbeat, nearby_enabled = true, and a recent location are
-- returned. Blocked pairs are excluded in both directions.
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
  distance_m integer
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
    -- ST_DWithin on geography is index-accelerated (GiST index on positions)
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
      as distance_m
  from obfuscated o
  order by distance_m
  limit 100;
$$;

-- -------------------------------------------------------------
-- nearby chat requests
-- -------------------------------------------------------------

-- Sends a "Say Hi" request. Enforces: sender discoverable,
-- recipient available & free, no blocks either way, no duplicate
-- pending request, and rate limits.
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

  if not exists (
    select 1 from public.presence where user_id = v_me and nearby_enabled
  ) then
    raise exception 'Turn on nearby visibility to send chat requests.' using errcode = 'P0001';
  end if;

  if not exists (
    select 1
    from public.sessions s
    join public.presence p on p.user_id = s.user_id
    where s.user_id = p_recipient_id
      and s.is_active
      and s.age_confirmed
      and s.last_seen_at > now() - interval '90 seconds'
      and p.nearby_enabled
      and not exists (
        select 1 from public.matches m
        where m.status = 'active'
          and (m.user_one = p_recipient_id or m.user_two = p_recipient_id)
      )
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

  insert into public.chat_requests (sender_id, recipient_id)
  values (v_me, p_recipient_id)
  returning id into v_id;

  return v_id;
end $$;

-- Accepts or declines an incoming request. On acceptance, creates
-- the conversation (match) atomically and returns its id.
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

  if exists (
    select 1 from public.matches m
    where m.status = 'active' and (m.user_one = v_me or m.user_two = v_me)
  ) then
    raise exception 'You are already in a conversation.' using errcode = 'P0001';
  end if;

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

  return v_match_id;
end $$;

-- -------------------------------------------------------------
-- random chat matchmaking (server-side, atomic)
-- -------------------------------------------------------------

-- Joins the random matchmaking queue and attempts an immediate
-- atomic pairing under a transaction-level advisory lock:
--   * never matches a user with themselves
--   * never matches users who blocked each other (either direction)
--   * never matches users already in a conversation
--   * never re-matches a pair that just ended (< 2 minutes ago)
--   * a partial unique index on active matches makes duplicate
--     pairing impossible even under concurrency
-- Returns {matched: bool, match_id?: uuid, queued_at?: timestamptz}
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

-- Leaves the random matchmaking queue (cancel / leaving the page).
create or replace function public.cancel_random_queue()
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
  delete from public.match_queue where user_id = v_me;
end $$;

-- -------------------------------------------------------------
-- conversations
-- -------------------------------------------------------------

-- Ends a conversation. Idempotent; only participants can end.
-- Also cancels any still-pending chat requests between the two.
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
        and (cr.sender_id in (m.user_one, m.user_two)
             or cr.recipient_id in (m.user_one, m.user_two))
    );
end $$;

-- -------------------------------------------------------------
-- safety: blocks & reports
-- -------------------------------------------------------------

-- Blocks a user: ends any active conversation between you,
-- cancels pending requests both ways.
create or replace function public.block_user(p_user_id uuid)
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
  if p_user_id is null or p_user_id = v_me then
    raise exception 'Invalid user.' using errcode = 'P0001';
  end if;

  insert into public.blocks (blocker_id, blocked_id)
  values (v_me, p_user_id)
  on conflict (blocker_id, blocked_id) do nothing;

  update public.matches
  set status = 'ended', ended_at = now()
  where status = 'active'
    and user_one = least(v_me, p_user_id)
    and user_two = greatest(v_me, p_user_id);

  update public.chat_requests
  set status = 'cancelled'
  where status = 'pending'
    and ((sender_id = v_me and recipient_id = p_user_id)
         or (sender_id = p_user_id and recipient_id = v_me));

  delete from public.match_queue
  where user_id in (v_me, p_user_id);
end $$;

create or replace function public.unblock_user(p_user_id uuid)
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
  delete from public.blocks
  where blocker_id = v_me and blocked_id = p_user_id;
end $$;

create or replace function public.report_user(
  p_reported_user_id uuid,
  p_reason           text,
  p_details          text default null,
  p_match_id         uuid default null
)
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
  if p_reported_user_id is null or p_reported_user_id = v_me then
    raise exception 'Invalid user.' using errcode = 'P0001';
  end if;
  if p_reason is null or char_length(btrim(p_reason)) < 3 then
    raise exception 'A reason is required.' using errcode = 'P0001';
  end if;

  insert into public.reports (reporter_id, reported_user_id, match_id, reason, details)
  values (v_me, p_reported_user_id, p_match_id, btrim(p_reason), p_details);
end $$;

-- -------------------------------------------------------------
-- message guards (rate limit; conversation membership is
-- enforced by RLS on insert)
-- -------------------------------------------------------------
create or replace function public.enforce_message_rules()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  select count(*) into v_count
  from public.messages
  where sender_id = new.sender_id
    and created_at > now() - interval '10 seconds';

  if v_count >= 12 then
    raise exception 'Slow down - you are sending messages too quickly.' using errcode = 'P0001';
  end if;

  return new;
end $$;

create trigger messages_rate_limit
  before insert on public.messages
  for each row
  execute function public.enforce_message_rules();

-- -------------------------------------------------------------
-- scheduled cleanup (called by pg_cron, see migration 5)
--
-- Retention policy (documented in README):
--   * pending chat requests expire after 90 s
--   * queue entries expire after 10 min
--   * sessions idle > 12 h are deactivated (user disappears from
--     discovery immediately because heartbeats stopped)
--   * raw locations are deleted after 24 h
--   * messages of conversations ended > 7 days ago are deleted
--   * ended conversations are deleted after 30 days
--   * resolved chat requests are deleted after 7 days
-- -------------------------------------------------------------
create or replace function public.cleanup_stale_data()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.chat_requests
  set status = 'expired'
  where status = 'pending' and expires_at < now();

  delete from public.match_queue
  where expires_at < now();

  update public.sessions
  set is_active = false
  where is_active
    and last_seen_at < now() - interval '12 hours';

  update public.presence p
  set nearby_enabled      = false,
      random_chat_enabled = false,
      updated_at          = now()
  from public.sessions s
  where s.user_id = p.user_id
    and not s.is_active
    and (p.nearby_enabled or p.random_chat_enabled);

  delete from public.locations
  where updated_at < now() - interval '24 hours';

  delete from public.messages m
  using public.matches mt
  where m.conversation_id = mt.id
    and mt.status = 'ended'
    and mt.ended_at < now() - interval '7 days';

  delete from public.matches
  where status = 'ended'
    and ended_at < now() - interval '30 days';

  delete from public.chat_requests
  where status <> 'pending'
    and created_at < now() - interval '7 days';
end $$;

-- -------------------------------------------------------------
-- grants: only authenticated users may execute RPCs
-- -------------------------------------------------------------
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated, service_role;
