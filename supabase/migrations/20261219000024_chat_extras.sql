-- =============================================================
-- rt: chat extras
--   1. Read receipts      messages.read_at, set by mark_messages_read()
--   2. Hearts             messages.liked, toggled by the recipient
--   3. Keep chatting      matches.keep_one / keep_two; when both are set
--                         the idle timeout becomes 30 minutes. A Weekly Pass
--                         perk: needs either participant to hold a pass
--   4. Chat ratings       chat_ratings, one thumbs up/down per person per chat
--   5. Contact masking    links, emails, @handles and phone numbers are
--                         always hidden in chat messages
--
-- Clients still cannot update messages or matches directly (no UPDATE
-- policies); every change goes through the security-definer RPCs below.
--
-- Ratings report (service role / SQL editor):
--   select rated_id, count(*) filter (where up) as ups,
--          count(*) filter (where not up) as downs
--   from public.chat_ratings group by rated_id order by downs desc;
-- =============================================================

alter table public.messages
  add column read_at timestamptz,
  add column liked   boolean not null default false;

alter table public.matches
  add column keep_one boolean not null default false,
  add column keep_two boolean not null default false;

-- -------------------------------------------------------------
-- 1. read receipts
-- -------------------------------------------------------------
create or replace function public.mark_messages_read(p_match_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.messages msg
  set read_at = now()
  from public.matches m
  where m.id = p_match_id
    and msg.conversation_id = m.id
    and (m.user_one = (select auth.uid()) or m.user_two = (select auth.uid()))
    and msg.sender_id <> (select auth.uid())
    and msg.read_at is null;
$$;

-- -------------------------------------------------------------
-- 2. hearts: only the recipient of a message can heart it
-- -------------------------------------------------------------
create or replace function public.toggle_message_like(p_message_id uuid)
returns boolean
language sql
security definer
set search_path = ''
as $$
  update public.messages msg
  set liked = not msg.liked
  from public.matches m
  where msg.id = p_message_id
    and m.id = msg.conversation_id
    and m.status = 'active'
    and (m.user_one = (select auth.uid()) or m.user_two = (select auth.uid()))
    and msg.sender_id <> (select auth.uid())
  returning msg.liked;
$$;

-- -------------------------------------------------------------
-- 3. keep chatting: returns true once both people asked, null if the
--    caller is not in this active chat
-- -------------------------------------------------------------
create or replace function public.request_keep_chatting(p_match_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me   uuid := auth.uid();
  v_kept boolean;
begin
  if exists (
    select 1 from public.matches m
    where m.id = p_match_id
      and m.status = 'active'
      and (m.user_one = v_me or m.user_two = v_me)
      and not public.has_active_pass(m.user_one)
      and not public.has_active_pass(m.user_two)
  ) then
    raise exception 'Keep chatting is a Weekly Pass perk.' using errcode = 'P0001';
  end if;

  update public.matches m
  set keep_one = m.keep_one or m.user_one = v_me,
      keep_two = m.keep_two or m.user_two = v_me
  where m.id = p_match_id
    and m.status = 'active'
    and (m.user_one = v_me or m.user_two = v_me)
  returning m.keep_one and m.keep_two into v_kept;
  return v_kept;
end $$;

-- Same as migration 18, except kept chats get 30 minutes (not forever, so a
-- chat both people abandoned still closes and frees them for Random).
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

  -- Close conversations that went quiet for longer than their timeout.
  with ended as (
    update public.matches
    set status = 'ended', ended_at = now()
    where status = 'active'
      and coalesce(
        (select max(msg.created_at)
           from public.messages msg
          where msg.conversation_id = matches.id),
        matches.created_at
      ) < now() - case
        when keep_one and keep_two then interval '30 minutes'
        when public.has_active_pass(matches.user_one)
          or public.has_active_pass(matches.user_two)
          then interval '3 minutes'
        else interval '1 minute'
      end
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

-- -------------------------------------------------------------
-- 4. chat ratings (server-side only; deleted with the match)
-- -------------------------------------------------------------
create table public.chat_ratings (
  match_id   uuid not null references public.matches (id) on delete cascade,
  rater_id   uuid not null references auth.users (id) on delete cascade,
  rated_id   uuid not null references auth.users (id) on delete cascade,
  up         boolean not null,
  created_at timestamptz not null default now(),
  primary key (match_id, rater_id)
);
create index chat_ratings_rated_idx on public.chat_ratings (rated_id);
alter table public.chat_ratings enable row level security;
revoke all on public.chat_ratings from anon, authenticated;

create or replace function public.rate_chat(p_match_id uuid, p_up boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me    uuid := auth.uid();
  v_other uuid;
begin
  if v_me is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;
  select case when m.user_one = v_me then m.user_two else m.user_one end
    into v_other
  from public.matches m
  where m.id = p_match_id
    and (m.user_one = v_me or m.user_two = v_me);
  if v_other is null then
    raise exception 'Conversation not found.' using errcode = 'P0001';
  end if;
  insert into public.chat_ratings (match_id, rater_id, rated_id, up)
  values (p_match_id, v_me, v_other, p_up)
  on conflict (match_id, rater_id) do update set up = excluded.up, created_at = now();
end $$;

-- -------------------------------------------------------------
-- 5. hide contact details in every chat message
-- -------------------------------------------------------------
create or replace function public.mask_contact_details(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select left(
    regexp_replace(
      regexp_replace(
        regexp_replace(
          regexp_replace(
            p_text,
            -- emails
            '[[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,}', '[hidden]', 'g'),
          -- links: scheme, www. or a bare domain on a common TLD
          '(https?://|www\.)[^[:space:]]+|[[:alnum:]-]+\.(com|net|org|io|in|me|co|app|gg|ly|link|xyz|ai|to|chat)\M(/[^[:space:]]*)?',
          '[hidden]', 'gi'),
        -- @handles (Instagram, Snapchat, Telegram...)
        '@[[:alnum:]_.]{3,}', '[hidden]', 'g'),
      -- phone numbers: 8+ digits, allowing spaces, dots, dashes, brackets
      '\+?[0-9]([[:space:]().-]*[0-9]){7,}', '[hidden]', 'g'),
    2000);
$$;

create or replace function public.mask_message_contact_details()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.content := public.mask_contact_details(new.content);
  return new;
end $$;

create trigger messages_mask_contact
  before insert on public.messages
  for each row
  execute function public.mask_message_contact_details();

-- -------------------------------------------------------------
-- grants
-- -------------------------------------------------------------
revoke execute on function public.mark_messages_read(uuid)        from public, anon;
revoke execute on function public.toggle_message_like(uuid)       from public, anon;
revoke execute on function public.request_keep_chatting(uuid)     from public, anon;
revoke execute on function public.rate_chat(uuid, boolean)        from public, anon;
revoke execute on function public.mask_contact_details(text)      from public, anon;
revoke execute on function public.mask_message_contact_details()  from public, anon, authenticated;
grant execute on function public.mark_messages_read(uuid)         to authenticated;
grant execute on function public.toggle_message_like(uuid)        to authenticated;
grant execute on function public.request_keep_chatting(uuid)      to authenticated;
grant execute on function public.rate_chat(uuid, boolean)         to authenticated;
grant execute on function public.mask_contact_details(text)       to authenticated, service_role;
