-- =============================================================
-- rt: idle conversations close after 1 minute of silence
--
-- * An active conversation with no message for 60 seconds ends
--   for both participants. The chat UI runs a live countdown and
--   triggers the end immediately; the heartbeat sweep below is
--   the server-side backstop (any online client closes idle
--   conversations, even if both participants are gone).
-- * The sweep cancels pending Say Hi requests between the pair
--   as well, mirroring end_conversation().
-- =============================================================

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

  -- Close conversations that went quiet for a full minute.
  with ended as (
    update public.matches
    set status = 'ended', ended_at = now()
    where status = 'active'
      and coalesce(
        (select max(msg.created_at)
           from public.messages msg
          where msg.conversation_id = matches.id),
        matches.created_at
      ) < now() - interval '60 seconds'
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