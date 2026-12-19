-- =============================================================
-- rt: fix Say Hi failing after a previous request expired
--
-- The partial unique index chat_requests_one_pending_idx covers all
-- rows with status = 'pending'. An expired request stays 'pending'
-- until the 5-minute cleanup job runs, so sending a new request to
-- the same person raised a duplicate-key error instead of working.
-- Expire stale pending requests for the pair before inserting, and
-- handle a concurrent insert race gracefully.
-- =============================================================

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
  on conflict (sender_id, recipient_id) where status = 'pending' do nothing
  returning id into v_id;

  if v_id is null then
    raise exception 'You already sent this person a request. Wait for their reply.' using errcode = 'P0001';
  end if;

  return v_id;
end $$;
