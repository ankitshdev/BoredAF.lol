-- =============================================================
-- rt: Weekly Pass priority + busy mode
--
-- 1. join_random_queue(): same as migration 16, but waiting pass holders
--    are picked first (then same country, then longest waiting).
-- 2. app_settings.realtime_pass_only (default off): "busy mode". When on,
--    the app keeps live (Realtime) connections for pass holders only and
--    free users fall back to polling, so a capped plan's connection slots
--    go to paying users. Toggle:
--      update public.app_settings set value = 'true'::jsonb
--      where key = 'realtime_pass_only';
--    get_app_flags() exposes it to clients.
-- =============================================================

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

    -- Set nearby_enabled = true so this user appears on the map
    -- after the conversation ends (the app is the location consent).
    perform public.set_presence(true, true);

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
    -- Weekly Pass holders waiting in the queue are matched first.
    case when public.has_active_pass(q.user_id) then 0 else 1 end,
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

  -- User is added to the random chat queue. Mark them as also
  -- discoverable nearby (the app is the location consent).
  insert into public.match_queue (user_id)
  values (v_me)
  on conflict (user_id) do nothing;

  -- Ensure nearby_enabled = true so this user appears on the map.
  perform public.set_presence(true, true);

  select queued_at into v_queued_at
  from public.match_queue
  where user_id = v_me;

  return jsonb_build_object('matched', false, 'queued_at', v_queued_at);
end $$;

revoke execute on function public.join_random_queue() from public, anon;
grant execute on function public.join_random_queue() to authenticated, service_role;

insert into public.app_settings (key, value)
values ('realtime_pass_only', 'false'::jsonb)
on conflict (key) do nothing;

create or replace function public.get_app_flags()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'realtime_pass_only',
    coalesce((select s.value = 'true'::jsonb from public.app_settings s
              where s.key = 'realtime_pass_only'), false)
  );
$$;

revoke execute on function public.get_app_flags() from public, anon;
grant execute on function public.get_app_flags() to authenticated;
