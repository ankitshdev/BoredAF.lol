-- =============================================================
-- Optional self-declared gender, picked on the landing page.
-- null = "don't want to disclose" (also the default for anyone
-- who taps Find someone without choosing).
--
-- create_session gains p_gender (default null). The old 4-arg
-- version is dropped so PostgREST never sees two matching
-- overloads; 4-arg calls from older clients still resolve here.
-- =============================================================

alter table public.sessions
  add column if not exists gender text
    check (gender in ('girl', 'boy'));

drop function if exists public.create_session(text, boolean, text, text);

create or replace function public.create_session(
  p_nickname      text,
  p_age_confirmed boolean,
  p_country       text default null,
  p_city          text default null,
  p_gender        text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_nick    text := btrim(coalesce(p_nickname, ''));
  v_country text := nullif(btrim(coalesce(p_country, '')), '');
  v_city    text := nullif(btrim(coalesce(p_city, '')), '');
  v_gender  text := nullif(btrim(coalesce(p_gender, '')), '');
begin
  if v_uid is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;
  if p_age_confirmed is not true then
    raise exception 'Age confirmation (18+) is required.' using errcode = 'P0001';
  end if;
  if v_gender is not null and v_gender not in ('girl', 'boy') then
    raise exception 'Unknown gender option.' using errcode = 'P0001';
  end if;
  perform public.assert_nickname_allowed(v_uid, v_nick);

  insert into public.sessions (user_id, nickname, nickname_is_custom, age_confirmed, is_active, last_seen_at, country, city, gender)
  values (v_uid, v_nick, not public.is_random_nickname(v_nick), true, true, now(), v_country, v_city, v_gender)
  on conflict (user_id) do update
    set nickname           = excluded.nickname,
        nickname_is_custom = excluded.nickname_is_custom,
        is_active          = true,
        age_confirmed      = true,
        last_seen_at       = now(),
        country            = coalesce(excluded.country, public.sessions.country),
        city               = coalesce(excluded.city, public.sessions.city),
        gender             = excluded.gender;

  insert into public.presence (user_id)
  values (v_uid)
  on conflict (user_id) do nothing;
end $$;

revoke execute on function public.create_session(text, boolean, text, text, text) from public, anon;
grant execute on function public.create_session(text, boolean, text, text, text) to authenticated, service_role;
