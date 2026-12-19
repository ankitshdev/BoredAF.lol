-- =============================================================
-- rt: Weekly Pass (no payment provider yet)
--
-- One-time 7-day pass perks:
--   * highlighted presence (pass badge + avatar frame / pin colour)
--   * wider Nearby reach: 100 km ring + client region hop
--   * 2x Say Hi limits (10 / 2 min, 6 pending) + 5 minute expiry
--   * 3 minute idle timeout in chats (applies to both participants)
--   * cosmetics: premium avatar frames, pin colours, sticker packs
--
-- Safety / free-tier rules stay unchanged: baseline discovery,
-- random chat, messaging, reporting and blocking are never gated.
--
-- Activation:
--   * Until Stripe Checkout + webhook are built, production grants
--     are made server-side with service_role via grant_weekly_pass().
--   * Local development can turn on activate_dev_pass() with
--     app_settings.allow_dev_pass_activation (see seed.sql). It
--     defaults to false and cannot be changed by app users.
-- =============================================================

-- -------------------------------------------------------------
-- pass records (history kept; active means expires_at > now())
-- -------------------------------------------------------------
create table public.passes (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users (id) on delete cascade,
  plan             text not null default 'weekly' check (plan = 'weekly'),
  granted_at       timestamptz not null default now(),
  expires_at       timestamptz not null,
  source           text not null default 'admin'
                   check (source in ('dev', 'admin', 'stripe', 'promo')),
  stripe_session_id text,
  created_at       timestamptz not null default now(),
  constraint passes_expiry_check check (expires_at > granted_at),
  constraint passes_stripe_session_unique unique (stripe_session_id)
);

create index passes_user_expiry_idx
  on public.passes (user_id, expires_at desc);

-- -------------------------------------------------------------
-- cosmetics preferences (masked to defaults unless a pass is active)
-- -------------------------------------------------------------
create table public.user_cosmetics (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  avatar_frame text not null default 'none'
               check (avatar_frame in ('none', 'sunburst', 'hearts', 'crown')),
  pin_color    text not null default 'classic'
               check (pin_color in ('classic', 'mint', 'lilac', 'sky', 'butter')),
  sticker_pack text not null default 'classic'
               check (sticker_pack in ('classic', 'party', 'chill')),
  updated_at   timestamptz not null default now()
);

-- -------------------------------------------------------------
-- server-only app settings (never readable/writable by clients)
-- -------------------------------------------------------------
create table public.app_settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);

insert into public.app_settings (key, value)
values ('allow_dev_pass_activation', 'false'::jsonb)
on conflict (key) do nothing;

-- -------------------------------------------------------------
-- RLS + explicit grants
-- -------------------------------------------------------------
alter table public.passes enable row level security;
alter table public.user_cosmetics enable row level security;
alter table public.app_settings enable row level security;

revoke all on public.passes from public, anon, authenticated;
grant select on public.passes to authenticated;
grant all on public.passes to service_role;

create policy "passes: read own"
on public.passes for select
to authenticated
using (user_id = auth.uid());

revoke all on public.user_cosmetics from public, anon, authenticated;
grant select on public.user_cosmetics to authenticated;
grant all on public.user_cosmetics to service_role;

create policy "user_cosmetics: read own"
on public.user_cosmetics for select
to authenticated
using (user_id = auth.uid());

revoke all on public.app_settings from public, anon, authenticated;
grant select, insert, update, delete on public.app_settings to service_role;
-- no RLS policies for any client role

-- -------------------------------------------------------------
-- internal helpers
-- -------------------------------------------------------------
create or replace function public.has_active_pass(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user_id is not null
    and exists (
      select 1
      from public.passes p
      where p.user_id = p_user_id
        and p.expires_at > now()
    );
$$;

create or replace function public.effective_cosmetics(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when public.has_active_pass(p_user_id) then
      jsonb_build_object(
        'avatar_frame', coalesce(c.avatar_frame, 'none'),
        'pin_color', coalesce(c.pin_color, 'classic'),
        'sticker_pack', coalesce(c.sticker_pack, 'classic')
      )
    else
      jsonb_build_object(
        'avatar_frame', 'none',
        'pin_color', 'classic',
        'sticker_pack', 'classic'
      )
  end
  from (select 1) as one
  left join public.user_cosmetics c on c.user_id = p_user_id;
$$;

revoke execute on function public.has_active_pass(uuid) from public, anon, authenticated;
grant execute on function public.has_active_pass(uuid) to service_role;

revoke execute on function public.effective_cosmetics(uuid) from public, anon, authenticated;
grant execute on function public.effective_cosmetics(uuid) to service_role;

-- -------------------------------------------------------------
-- client pass status + cosmetics selection
-- -------------------------------------------------------------
create or replace function public.get_my_pass()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := auth.uid();
  v_expires  timestamptz;
  v_plan     text;
  v_dev      boolean := false;
begin
  if v_uid is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;

  select p.expires_at, p.plan
    into v_expires, v_plan
  from public.passes p
  where p.user_id = v_uid
    and p.expires_at > now()
  order by p.expires_at desc
  limit 1;

  select coalesce((s.value)::text::boolean, false)
    into v_dev
  from public.app_settings s
  where s.key = 'allow_dev_pass_activation';
  v_dev := coalesce(v_dev, false);

  return jsonb_build_object(
    'active', v_expires is not null,
    'plan', v_plan,
    'expires_at', v_expires,
    'cosmetics', public.effective_cosmetics(v_uid),
    'dev_activation_available', v_dev,
    'server_time', now()
  );
end $$;

create or replace function public.set_my_cosmetics(
  p_avatar_frame text default null,
  p_pin_color    text default null,
  p_sticker_pack text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_active boolean;
  v_frame  text;
  v_pin    text;
  v_pack   text;
begin
  if v_uid is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;
  perform public.assert_active_session(v_uid);
  v_active := public.has_active_pass(v_uid);

  -- Preferences only apply while a pass is active; expired passes fall
  -- back to the free defaults.
  if v_active then
    select c.avatar_frame, c.pin_color, c.sticker_pack
      into v_frame, v_pin, v_pack
    from public.user_cosmetics c
    where c.user_id = v_uid;
  end if;

  v_frame := coalesce(p_avatar_frame, v_frame, 'none');
  v_pin   := coalesce(p_pin_color, v_pin, 'classic');
  v_pack  := coalesce(p_sticker_pack, v_pack, 'classic');

  if v_frame not in ('none', 'sunburst', 'hearts', 'crown') then
    raise exception 'Unknown avatar frame.' using errcode = 'P0001';
  end if;
  if v_pin not in ('classic', 'mint', 'lilac', 'sky', 'butter') then
    raise exception 'Unknown pin color.' using errcode = 'P0001';
  end if;
  if v_pack not in ('classic', 'party', 'chill') then
    raise exception 'Unknown sticker pack.' using errcode = 'P0001';
  end if;

  if not v_active and (v_frame <> 'none' or v_pin <> 'classic' or v_pack <> 'classic') then
    raise exception 'A Weekly Pass is needed for those extras.' using errcode = 'P0001';
  end if;

  insert into public.user_cosmetics
    (user_id, avatar_frame, pin_color, sticker_pack, updated_at)
  values (v_uid, v_frame, v_pin, v_pack, now())
  on conflict (user_id) do update
    set avatar_frame = excluded.avatar_frame,
        pin_color = excluded.pin_color,
        sticker_pack = excluded.sticker_pack,
        updated_at = now();

  return public.effective_cosmetics(v_uid);
end $$;

-- -------------------------------------------------------------
-- pass activation
-- -------------------------------------------------------------

-- Local/dev-only test activation. Requires a real (non-anonymous)
-- account and the server-side allow_dev_pass_activation flag.
create or replace function public.activate_dev_pass()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_dev     boolean := false;
  v_base    timestamptz;
  v_expires timestamptz;
begin
  if v_uid is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;
  perform public.assert_active_session(v_uid);

  if not exists (
    select 1
    from auth.users u
    where u.id = v_uid
      and coalesce(u.is_anonymous, false) = false
  ) then
    raise exception 'Create an account first to get a Weekly Pass.' using errcode = 'P0001';
  end if;

  select coalesce((s.value)::text::boolean, false)
    into v_dev
  from public.app_settings s
  where s.key = 'allow_dev_pass_activation';

  if coalesce(v_dev, false) is not true then
    raise exception 'Weekly Pass checkout is not available yet.' using errcode = 'P0001';
  end if;

  -- Buying again extends from max(now(), existing expiry).
  select greatest(now(), coalesce(max(p.expires_at), now()))
    into v_base
  from public.passes p
  where p.user_id = v_uid;

  v_expires := v_base + interval '7 days';

  insert into public.passes (user_id, plan, granted_at, expires_at, source)
  values (v_uid, 'weekly', now(), v_expires, 'dev');

  return jsonb_build_object(
    'active', true,
    'plan', 'weekly',
    'expires_at', v_expires,
    'cosmetics', public.effective_cosmetics(v_uid)
  );
end $$;

-- Server-side grant for admins / the future Stripe webhook.
-- Only service_role can execute this (never expose it to the browser).
create or replace function public.grant_weekly_pass(
  p_user_id uuid,
  p_days    integer default 7,
  p_source  text default 'admin'
)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_base    timestamptz;
  v_expires timestamptz;
begin
  if p_user_id is null then
    raise exception 'Invalid user.' using errcode = 'P0001';
  end if;
  if p_days is null or p_days < 1 or p_days > 365 then
    raise exception 'Days must be between 1 and 365.' using errcode = 'P0001';
  end if;
  if p_source not in ('admin', 'stripe', 'promo') then
    raise exception 'Unknown pass source.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from auth.users u where u.id = p_user_id) then
    raise exception 'User not found.' using errcode = 'P0001';
  end if;

  select greatest(now(), coalesce(max(p.expires_at), now()))
    into v_base
  from public.passes p
  where p.user_id = p_user_id;

  v_expires := v_base + make_interval(days => p_days);

  insert into public.passes (user_id, plan, granted_at, expires_at, source)
  values (p_user_id, 'weekly', now(), v_expires, p_source);

  return v_expires;
end $$;

-- -------------------------------------------------------------
-- Say Hi: pass senders get 2x limits + 5 minute expiry
-- -------------------------------------------------------------
create or replace function public.send_chat_request(p_recipient_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me          uuid := auth.uid();
  v_id          uuid;
  v_match_id    uuid;
  v_has_pass    boolean;
  v_max_recent  integer;
  v_max_pending integer;
  v_ttl         interval;
begin
  if v_me is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;
  perform public.assert_active_session(v_me);

  v_has_pass    := public.has_active_pass(v_me);
  v_max_recent  := case when v_has_pass then 10 else 5 end;
  v_max_pending := case when v_has_pass then 6 else 3 end;
  v_ttl         := case when v_has_pass then interval '5 minutes' else interval '1 minute' end;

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
  ) >= v_max_recent then
    raise exception 'Too many requests. Please wait a moment.' using errcode = 'P0001';
  end if;

  if (
    select count(*) from public.chat_requests
    where sender_id = v_me and status = 'pending' and expires_at > now()
  ) >= v_max_pending then
    raise exception 'You have too many pending requests. Wait for them to resolve.' using errcode = 'P0001';
  end if;

  -- Serialize with random matchmaking / auto-accept so one person can
  -- never end up in two active conversations.
  perform pg_advisory_xact_lock(hashtext('rt_random_matchmaking'));

  -- Nearby beats random: if the recipient is currently in the random
  -- queue, connect now with no accept popup, provided both are free.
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
  values (v_me, p_recipient_id, now() + v_ttl)
  on conflict (sender_id, recipient_id) where status = 'pending' do nothing
  returning id into v_id;

  if v_id is null then
    raise exception 'You already sent this person a request. Wait for their reply.' using errcode = 'P0001';
  end if;

  return v_id;
end $$;

-- -------------------------------------------------------------
-- heartbeat: idle sweep uses 3 min when either participant has a
-- pass, otherwise the free 1 min timeout
-- -------------------------------------------------------------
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
-- read RPCs now include pass badges / cosmetics (and chat timeout)
-- -------------------------------------------------------------
drop function if exists public.get_chat_partner(uuid);

create function public.get_chat_partner(p_match_id uuid)
returns table (
  user_id              uuid,
  nickname             text,
  country              text,
  city                 text,
  lat                  double precision,
  lng                  double precision,
  has_pass             boolean,
  avatar_frame         text,
  pin_color            text,
  idle_timeout_seconds integer
)
language sql
stable
security definer
set search_path = public, extensions
as $$
  with me as (
    select
      case
        when m.user_one = (select auth.uid()) then m.user_two
        when m.user_two = (select auth.uid()) then m.user_one
      end as partner_id,
      public.has_active_pass(m.user_one)
        or public.has_active_pass(m.user_two) as extended_idle
    from public.matches m
    where m.id = p_match_id
      and (m.user_one = (select auth.uid()) or m.user_two = (select auth.uid()))
  )
  select
    s.user_id,
    s.nickname,
    s.country,
    s.city,
    case when l.user_id is not null then
      round(st_y(l.position::geometry)::numeric, 3)::double precision
        + ((abs(hashtext(s.user_id::text || ':lat')) % 2001) - 1000)::double precision / 1000000.0
    end as lat,
    case when l.user_id is not null then
      round(st_x(l.position::geometry)::numeric, 3)::double precision
        + ((abs(hashtext(s.user_id::text || ':lng')) % 2001) - 1000)::double precision / 1000000.0
    end as lng,
    public.has_active_pass(s.user_id) as has_pass,
    public.effective_cosmetics(s.user_id)->>'avatar_frame' as avatar_frame,
    public.effective_cosmetics(s.user_id)->>'pin_color' as pin_color,
    case when me.extended_idle then 180 else 60 end as idle_timeout_seconds
  from me
  join public.sessions s on s.user_id = me.partner_id
  left join public.locations l
    on l.user_id = me.partner_id
   and l.updated_at > now() - interval '10 minutes';
$$;

drop function if exists public.list_pending_chat_requests();

create function public.list_pending_chat_requests()
returns table (
  id           uuid,
  sender_id    uuid,
  nickname     text,
  created_at   timestamptz,
  expires_at   timestamptz,
  country      text,
  city         text,
  lat          double precision,
  lng          double precision,
  has_pass     boolean,
  avatar_frame text,
  pin_color    text
)
language sql
stable
security definer
set search_path = public, extensions
as $$
  select
    cr.id,
    cr.sender_id,
    s.nickname,
    cr.created_at,
    cr.expires_at,
    s.country,
    s.city,
    case when l.user_id is not null then
      round(st_y(l.position::geometry)::numeric, 3)::double precision
        + ((abs(hashtext(s.user_id::text || ':lat')) % 2001) - 1000)::double precision / 1000000.0
    end as lat,
    case when l.user_id is not null then
      round(st_x(l.position::geometry)::numeric, 3)::double precision
        + ((abs(hashtext(s.user_id::text || ':lng')) % 2001) - 1000)::double precision / 1000000.0
    end as lng,
    public.has_active_pass(s.user_id) as has_pass,
    public.effective_cosmetics(s.user_id)->>'avatar_frame' as avatar_frame,
    public.effective_cosmetics(s.user_id)->>'pin_color' as pin_color
  from public.chat_requests cr
  join public.sessions s on s.user_id = cr.sender_id
  left join public.locations l
    on l.user_id = cr.sender_id
   and l.updated_at > now() - interval '10 minutes'
  where cr.recipient_id = (select auth.uid())
    and cr.status = 'pending'
    and cr.expires_at > now()
  order by cr.created_at asc, cr.id asc
  limit 50;
$$;

create or replace function public.online_users()
returns jsonb
language sql
stable
security definer
set search_path = public, extensions
as $$
  select jsonb_build_object(
    'total', (
      select count(*)
      from public.sessions s
      where s.is_active
        and s.age_confirmed
        and s.last_seen_at > now() - interval '90 seconds'
        and s.user_id <> (select auth.uid())
    ),
    'people', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'user_id', x.user_id,
            'nickname', x.nickname,
            'in_chat', x.in_chat,
            'country', x.country,
            'city', x.city,
            'lat', x.lat,
            'lng', x.lng,
            'has_pass', x.has_pass,
            'avatar_frame', x.avatar_frame,
            'pin_color', x.pin_color
          )
          order by x.created_at desc
        ),
        '[]'::jsonb
      )
      from (
        select
          s.user_id,
          s.nickname,
          s.created_at,
          s.country,
          s.city,
          exists (
            select 1 from public.matches m
            where m.status = 'active'
              and (m.user_one = s.user_id or m.user_two = s.user_id)
          ) as in_chat,
          case when l.user_id is not null then
            round(st_y(l.position::geometry)::numeric, 3)::double precision
              + ((abs(hashtext(s.user_id::text || ':lat')) % 2001) - 1000)::double precision / 1000000.0
          end as lat,
          case when l.user_id is not null then
            round(st_x(l.position::geometry)::numeric, 3)::double precision
              + ((abs(hashtext(s.user_id::text || ':lng')) % 2001) - 1000)::double precision / 1000000.0
          end as lng,
          public.has_active_pass(s.user_id) as has_pass,
          public.effective_cosmetics(s.user_id)->>'avatar_frame' as avatar_frame,
          public.effective_cosmetics(s.user_id)->>'pin_color' as pin_color
        from public.sessions s
        left join public.locations l
          on l.user_id = s.user_id
         and l.updated_at > now() - interval '10 minutes'
        where s.is_active
          and s.age_confirmed
          and s.last_seen_at > now() - interval '90 seconds'
          and s.user_id <> (select auth.uid())
        order by s.created_at desc
        limit 5
      ) x
    )
  );
$$;

drop function if exists public.nearby_users(double precision, double precision, integer);

create function public.nearby_users(
  p_lat      double precision,
  p_lng      double precision,
  p_radius_m integer default 3000
)
returns table (
  user_id      uuid,
  nickname     text,
  lat          double precision,
  lng          double precision,
  distance_m   integer,
  available    boolean,
  country      text,
  city         text,
  has_pass     boolean,
  avatar_frame text,
  pin_color    text
)
language sql
stable
security definer
set search_path = public, extensions
as $$
  with params as (
    select
      (select auth.uid()) as me,
      least(
        greatest(coalesce(p_radius_m, 3000), 100),
        case when public.has_active_pass((select auth.uid())) then 100000 else 50000 end
      ) as radius_m,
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
  loc_raw as (
    select
      l.user_id,
      s.nickname,
      s.country,
      s.city,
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
  loc_obf as (
    select
      user_id,
      nickname,
      country,
      city,
      case when raw_lat is not null then
        round(raw_lat::numeric, 3)::double precision
          + ((abs(hashtext(user_id::text || ':lat')) % 2001) - 1000)::double precision / 1000000.0
      else
        ((abs(hashtext(user_id::text || ':lat')) % 2001) - 1000)::double precision / 1000000.0
      end as lat,
      case when raw_lng is not null then
        round(raw_lng::numeric, 3)::double precision
          + ((abs(hashtext(user_id::text || ':lng')) % 2001) - 1000)::double precision / 1000000.0
      else
        ((abs(hashtext(user_id::text || ':lng')) % 2001) - 1000)::double precision / 1000000.0
      end as lng,
      public.has_active_pass(user_id) as has_pass,
      public.effective_cosmetics(user_id)->>'avatar_frame' as avatar_frame,
      public.effective_cosmetics(user_id)->>'pin_color' as pin_color
    from loc_raw
  ),
  rc_candidates as (
    select
      q.user_id,
      s.nickname,
      s.country,
      s.city,
      ((abs(hashtext(q.user_id::text || ':lat')) % 2001) - 1000)::double precision / 1000000.0
        as lat,
      ((abs(hashtext(q.user_id::text || ':lng')) % 2001) - 1000)::double precision / 1000000.0
        as lng,
      public.has_active_pass(q.user_id) as has_pass,
      public.effective_cosmetics(q.user_id)->>'avatar_frame' as avatar_frame,
      public.effective_cosmetics(q.user_id)->>'pin_color' as pin_color
    from public.match_queue q
    join public.sessions s on s.user_id = q.user_id
    join public.presence p on p.user_id = q.user_id
    where q.expires_at > now()
      and p.random_chat_enabled = true
      and not exists (
        select 1 from loc_raw l where l.user_id = q.user_id
      )
      and not exists (
        select 1 from public.matches m
        where m.status = 'active'
          and (m.user_one = q.user_id or m.user_two = q.user_id)
      )
      and not exists (
        select 1 from public.blocks b
        where (b.blocker_id = (select me from params) and b.blocked_id = q.user_id)
           or (b.blocker_id = q.user_id and b.blocked_id = (select me from params))
      )
  )
  select
    user_id,
    nickname,
    lat,
    lng,
    (round(ST_Distance(ST_MakePoint(lng, lat)::geography, (select me_point from params)) / 25.0) * 25)::integer
      as distance_m,
    not exists (
      select 1 from public.matches m
      where m.status = 'active'
        and (m.user_one = user_id or m.user_two = user_id)
    ) as available,
    country,
    city,
    has_pass,
    avatar_frame,
    pin_color
  from (
    select * from loc_obf
    union all
    select * from rc_candidates
  ) combined
  order by distance_m;
$$;

-- -------------------------------------------------------------
-- explicit grants for new + recreated client RPCs
-- -------------------------------------------------------------
revoke execute on function public.get_my_pass() from public, anon;
grant execute on function public.get_my_pass() to authenticated, service_role;

revoke execute on function public.set_my_cosmetics(text, text, text) from public, anon;
grant execute on function public.set_my_cosmetics(text, text, text) to authenticated, service_role;

revoke execute on function public.activate_dev_pass() from public, anon;
grant execute on function public.activate_dev_pass() to authenticated, service_role;

revoke execute on function public.grant_weekly_pass(uuid, integer, text) from public, anon, authenticated;
grant execute on function public.grant_weekly_pass(uuid, integer, text) to service_role;

revoke execute on function public.send_chat_request(uuid) from public, anon;
grant execute on function public.send_chat_request(uuid) to authenticated, service_role;

revoke execute on function public.get_chat_partner(uuid) from public, anon;
grant execute on function public.get_chat_partner(uuid) to authenticated, service_role;

revoke execute on function public.list_pending_chat_requests() from public, anon;
grant execute on function public.list_pending_chat_requests() to authenticated, service_role;

revoke execute on function public.online_users() from public, anon;
grant execute on function public.online_users() to authenticated, service_role;

revoke execute on function public.nearby_users(double precision, double precision, integer) from public, anon;
grant execute on function public.nearby_users(double precision, double precision, integer) to authenticated, service_role;
