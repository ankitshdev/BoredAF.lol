-- =============================================================
-- rt: admin dashboard.
--
-- admins       who may open /admin (added by hand, never by clients).
-- banned_users a ban that sticks: setting sessions.is_active = false
--              alone is undone by start_session(), so a trigger now
--              refuses to (re)activate a banned user's session.
-- admin_*()    every admin function checks is_admin() itself, so the
--              page being hidden is not the only protection.
-- =============================================================

create table public.admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.banned_users (
  user_id   uuid primary key references auth.users (id) on delete cascade,
  banned_at timestamptz not null default now(),
  banned_by uuid references auth.users (id) on delete set null
);

alter table public.admins enable row level security;
alter table public.banned_users enable row level security;
revoke all on public.admins, public.banned_users from anon, authenticated;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.admins a where a.user_id = (select auth.uid())
  );
$$;
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated, service_role;

-- Banned users cannot get an active session back.
create or replace function public.sessions_refuse_banned()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.is_active
     and exists (select 1 from public.banned_users b where b.user_id = new.user_id) then
    raise exception 'This account has been banned for breaking the rules.';
  end if;
  return new;
end;
$$;

create trigger sessions_refuse_banned
  before insert or update of is_active on public.sessions
  for each row execute function public.sessions_refuse_banned();

create or replace function public.admin_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Not allowed.';
  end if;

  return jsonb_build_object(
    'online', (select count(*) from public.sessions s
               where s.is_active and s.last_seen_at > now() - interval '90 seconds'),
    'active_chats', (select count(*) from public.matches m where m.status = 'active'),
    'active_passes', (select count(distinct p.user_id) from public.passes p
                      where p.expires_at > now()),
    'payments_7d', (select count(*) from public.pass_payments pp
                    where pp.created_at > now() - interval '7 days'
                      and pp.refunded_at is null),
    'banned', (select count(*) from public.banned_users),
    'busy_mode', coalesce((select (st.value)::text = 'true' from public.app_settings st
                           where st.key = 'realtime_pass_only'), false),
    'reports', coalesce((
      select jsonb_agg(row_to_json(x) order by x.reporters desc, x.latest desc)
      from (
        select
          r.reported_user_id as user_id,
          s.nickname,
          count(*) as reports,
          count(distinct r.reporter_id) as reporters,
          string_agg(distinct r.reason, ', ') as reasons,
          (select count(*) from public.chat_ratings cr
            where cr.rated_id = r.reported_user_id and not cr.up) as thumbs_down,
          max(r.created_at) as latest,
          left(string_agg(r.details, ' | ' order by r.created_at desc)
               filter (where r.details is not null), 300) as details,
          exists (select 1 from public.banned_users b
                  where b.user_id = r.reported_user_id) as banned
        from public.reports r
        left join public.sessions s on s.user_id = r.reported_user_id
        where r.created_at > now() - interval '7 days'
        group by r.reported_user_id, s.nickname
        order by count(distinct r.reporter_id) desc, max(r.created_at) desc
        limit 50
      ) x
    ), '[]'::jsonb)
  );
end;
$$;
revoke execute on function public.admin_overview() from public, anon;
grant execute on function public.admin_overview() to authenticated;

create or replace function public.admin_set_ban(p_user_id uuid, p_banned boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Not allowed.';
  end if;
  if p_user_id = (select auth.uid()) then
    raise exception 'You cannot ban yourself.';
  end if;

  if p_banned then
    insert into public.banned_users (user_id, banned_by)
    values (p_user_id, (select auth.uid()))
    on conflict (user_id) do nothing;
    update public.sessions set is_active = false where user_id = p_user_id;
    delete from public.match_queue where user_id = p_user_id;
    delete from public.locations where user_id = p_user_id;
    update public.matches set status = 'ended', ended_at = now()
    where status = 'active' and (user_one = p_user_id or user_two = p_user_id);
  else
    delete from public.banned_users where user_id = p_user_id;
  end if;
end;
$$;
revoke execute on function public.admin_set_ban(uuid, boolean) from public, anon;
grant execute on function public.admin_set_ban(uuid, boolean) to authenticated;

create or replace function public.admin_set_busy_mode(p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Not allowed.';
  end if;
  update public.app_settings set value = to_jsonb(p_on)
  where key = 'realtime_pass_only';
end;
$$;
revoke execute on function public.admin_set_busy_mode(boolean) from public, anon;
grant execute on function public.admin_set_busy_mode(boolean) to authenticated;
