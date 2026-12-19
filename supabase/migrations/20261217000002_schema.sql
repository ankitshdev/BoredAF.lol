-- =============================================================
-- rt: core schema
--
-- Privacy model:
--   * public.locations is NEVER readable through the Data API
--     (RLS enabled, no policies). Only SECURITY DEFINER functions
--     touch it, and they only ever return obfuscated coordinates.
--   * All matching / request / conversation logic lives in
--     SECURITY DEFINER functions (migration 3), never in the
--     browser.
-- =============================================================

-- -------------------------------------------------------------
-- sessions: one row per anonymous app user (1:1 with auth.users)
-- -------------------------------------------------------------
create table public.sessions (
  user_id       uuid primary key references auth.users (id) on delete cascade,
  nickname      text not null check (nickname ~ '^[A-Za-z0-9 ._\-]{2,24}$'),
  age_confirmed boolean not null default false,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now()
);

create index sessions_last_seen_idx
  on public.sessions (last_seen_at)
  where is_active;

-- -------------------------------------------------------------
-- presence: availability flags, updated by heartbeat
-- -------------------------------------------------------------
create table public.presence (
  status              text not null default 'online'
                      check (status in ('online', 'available', 'unavailable')),
  user_id             uuid primary key references auth.users (id) on delete cascade,
  nearby_enabled      boolean not null default false,
  random_chat_enabled boolean not null default true,
  updated_at          timestamptz not null default now()
);

-- -------------------------------------------------------------
-- locations: raw GPS positions (PRIVATE — no RLS policies at all,
-- only SECURITY DEFINER functions may read/write)
-- -------------------------------------------------------------
create table public.locations (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  position   extensions.geography(Point, 4326) not null,
  updated_at timestamptz not null default now()
);

create index locations_position_idx
  on public.locations using gist (position);

-- -------------------------------------------------------------
-- matches: a conversation between two users (nearby or random).
-- user_one < user_two is enforced so a pair can only exist once
-- while active (partial unique index below).
-- -------------------------------------------------------------
create table public.matches (
  id         uuid primary key default gen_random_uuid(),
  user_one   uuid not null references auth.users (id) on delete cascade,
  user_two   uuid not null references auth.users (id) on delete cascade,
  match_type text not null check (match_type in ('nearby', 'random')),
  status     text not null default 'active' check (status in ('active', 'ended')),
  created_at timestamptz not null default now(),
  ended_at   timestamptz,
  constraint matches_canonical_order check (user_one < user_two),
  constraint matches_ended_at_check check ((status = 'ended') = (ended_at is not null))
);

create unique index matches_active_pair_idx
  on public.matches (user_one, user_two)
  where status = 'active';

create index matches_user_one_idx on public.matches (user_one, status);
create index matches_user_two_idx on public.matches (user_two, status);
create index matches_ended_idx    on public.matches (ended_at) where status = 'ended';

-- -------------------------------------------------------------
-- chat_requests: "Say Hi" requests from the nearby map
-- -------------------------------------------------------------
create table public.chat_requests (
  id           uuid primary key default gen_random_uuid(),
  sender_id    uuid not null references auth.users (id) on delete cascade,
  recipient_id uuid not null references auth.users (id) on delete cascade,
  status       text not null default 'pending'
               check (status in ('pending', 'accepted', 'declined', 'expired', 'cancelled')),
  match_id     uuid references public.matches (id) on delete set null,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '90 seconds',
  constraint chat_requests_no_self check (sender_id <> recipient_id)
);

create index chat_requests_recipient_idx on public.chat_requests (recipient_id, status);
create index chat_requests_sender_idx    on public.chat_requests (sender_id, status);
create index chat_requests_expires_idx   on public.chat_requests (expires_at)
  where status = 'pending';

-- only one pending request per sender/recipient pair
create unique index chat_requests_one_pending_idx
  on public.chat_requests (sender_id, recipient_id)
  where status = 'pending';

-- -------------------------------------------------------------
-- match_queue: random-chat matchmaking queue (server-side only)
-- -------------------------------------------------------------
create table public.match_queue (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  queued_at  timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '10 minutes'
);

create index match_queue_queued_idx on public.match_queue (queued_at);

-- -------------------------------------------------------------
-- messages: realtime chat within a match (the conversation)
-- -------------------------------------------------------------
create table public.messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.matches (id) on delete cascade,
  sender_id       uuid not null references auth.users (id) on delete cascade,
  content         text not null check (char_length(content) between 1 and 2000 and char_length(btrim(content)) >= 1),
  created_at      timestamptz not null default now()
);

create index messages_conversation_idx on public.messages (conversation_id, created_at);
create index messages_sender_rate_idx  on public.messages (sender_id, created_at);

-- -------------------------------------------------------------
-- blocks
-- -------------------------------------------------------------
create table public.blocks (
  id         uuid primary key default gen_random_uuid(),
  blocker_id uuid not null references auth.users (id) on delete cascade,
  blocked_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint blocks_unique_pair unique (blocker_id, blocked_id),
  constraint blocks_no_self     check (blocker_id <> blocked_id)
);

-- -------------------------------------------------------------
-- reports (moderation; readable only via service role / dashboard)
-- -------------------------------------------------------------
create table public.reports (
  id               uuid primary key default gen_random_uuid(),
  reporter_id      uuid not null references auth.users (id) on delete cascade,
  reported_user_id uuid not null references auth.users (id) on delete cascade,
  match_id         uuid references public.matches (id) on delete set null,
  reason           text not null check (char_length(btrim(reason)) between 3 and 100),
  details          text check (details is null or char_length(details) <= 1000),
  created_at       timestamptz not null default now()
);

create index reports_reported_idx on public.reports (reported_user_id, created_at);
