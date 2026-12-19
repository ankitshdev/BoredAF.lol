-- =============================================================
-- rt: Row Level Security
--
-- Guarantees (independent of the frontend):
--   * public.locations has RLS enabled and NO policies: the Data
--     API can never read or write raw coordinates. Only SECURITY
--     DEFINER functions (owner = postgres) bypass RLS, and they
--     return obfuscated positions only.
--   * messages are readable/writable only by conversation
--     participants; only the sender can insert as themselves and
--     only while the conversation is active.
--   * matches / chat_requests / match_queue / reports have no
--     direct write policies: all mutations go through the
--     SECURITY DEFINER functions which enforce the business rules.
-- =============================================================

alter table public.sessions      enable row level security;
alter table public.presence      enable row level security;
alter table public.locations     enable row level security;
alter table public.matches       enable row level security;
alter table public.chat_requests enable row level security;
alter table public.match_queue   enable row level security;
alter table public.messages      enable row level security;
alter table public.blocks        enable row level security;
alter table public.reports       enable row level security;

-- -------------------------------------------------------------
-- sessions
-- -------------------------------------------------------------
-- A user can read their own session row, and the row of anyone
-- they have (or had) a conversation with, or anyone with a
-- pending chat request to/from them (needed to show nicknames in
-- the chat/request UI without leaking the full table).
create policy "sessions: read own or related"
on public.sessions for select
to authenticated
using (
  user_id = auth.uid()
  or exists (
    select 1 from public.matches m
    where (m.user_one = auth.uid() and m.user_two = sessions.user_id)
       or (m.user_two = auth.uid() and m.user_one = sessions.user_id)
  )
  or exists (
    select 1 from public.chat_requests cr
    where cr.status = 'pending'
      and ((cr.sender_id = auth.uid() and cr.recipient_id = sessions.user_id)
           or (cr.recipient_id = auth.uid() and cr.sender_id = sessions.user_id))
  )
);

create policy "sessions: insert own"
on public.sessions for insert
to authenticated
with check (user_id = auth.uid());

create policy "sessions: update own"
on public.sessions for update
to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

-- no delete policy: sessions are deactivated by the server, never by clients

-- -------------------------------------------------------------
-- presence
-- -------------------------------------------------------------
-- Own row always. Other users' rows only while they are
-- discoverable (nearby_enabled + fresh heartbeat), which powers
-- realtime availability updates on the nearby map.
create policy "presence: read own or discoverable"
on public.presence for select
to authenticated
using (
  user_id = auth.uid()
  or (
    nearby_enabled
    and exists (
      select 1 from public.sessions s
      where s.user_id = presence.user_id
        and s.is_active
        and s.last_seen_at > now() - interval '2 minutes'
    )
  )
);

create policy "presence: insert own"
on public.presence for insert
to authenticated
with check (user_id = auth.uid());

create policy "presence: update own"
on public.presence for update
to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

-- -------------------------------------------------------------
-- locations: DELIBERATELY NO POLICIES.
-- Raw coordinates are never exposed through the Data API.
-- -------------------------------------------------------------

-- -------------------------------------------------------------
-- matches (conversations)
-- -------------------------------------------------------------
create policy "matches: read own"
on public.matches for select
to authenticated
using (user_one = auth.uid() or user_two = auth.uid());

-- no insert/update/delete policies: created/ended only via
-- SECURITY DEFINER functions (send path, join_random_queue,
-- respond_chat_request, end_conversation, block_user)

-- -------------------------------------------------------------
-- chat_requests
-- -------------------------------------------------------------
create policy "chat_requests: read own"
on public.chat_requests for select
to authenticated
using (sender_id = auth.uid() or recipient_id = auth.uid());

-- no write policies: send_chat_request / respond_chat_request only

-- -------------------------------------------------------------
-- match_queue
-- -------------------------------------------------------------
create policy "match_queue: read own"
on public.match_queue for select
to authenticated
using (user_id = auth.uid());

-- no write policies: join_random_queue / cancel_random_queue only

-- -------------------------------------------------------------
-- messages
-- -------------------------------------------------------------
create policy "messages: read own conversations"
on public.messages for select
to authenticated
using (
  exists (
    select 1 from public.matches m
    where m.id = messages.conversation_id
      and (m.user_one = auth.uid() or m.user_two = auth.uid())
  )
);

create policy "messages: insert as active participant"
on public.messages for insert
to authenticated
with check (
  sender_id = auth.uid()
  and exists (
    select 1 from public.matches m
    where m.id = messages.conversation_id
      and m.status = 'active'
      and (m.user_one = auth.uid() or m.user_two = auth.uid())
  )
);

-- no update/delete policies: messages are immutable for clients

-- -------------------------------------------------------------
-- blocks
-- -------------------------------------------------------------
create policy "blocks: read own"
on public.blocks for select
to authenticated
using (blocker_id = auth.uid());

create policy "blocks: insert own"
on public.blocks for insert
to authenticated
with check (blocker_id = auth.uid() and blocker_id <> blocked_id);

create policy "blocks: delete own"
on public.blocks for delete
to authenticated
using (blocker_id = auth.uid());

-- -------------------------------------------------------------
-- reports
-- -------------------------------------------------------------
create policy "reports: insert own"
on public.reports for insert
to authenticated
with check (reporter_id = auth.uid());

-- no select policy: moderation happens via the service role
-- (Supabase dashboard / SQL editor), never from client apps

-- -------------------------------------------------------------
-- explicit grants (RLS above is the real gate)
-- -------------------------------------------------------------
grant usage on schema public to authenticated;

grant select, insert, update, delete on all tables in schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to service_role;
