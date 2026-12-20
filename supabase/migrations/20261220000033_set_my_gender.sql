-- =============================================================
-- Lets a signed-in person change their self-declared gender from
-- the landing page without re-running create_session (which would
-- also reset their nickname). null = don't want to disclose.
-- =============================================================

create or replace function public.set_my_gender(p_gender text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_gender text := nullif(btrim(coalesce(p_gender, '')), '');
begin
  if v_uid is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;
  if v_gender is not null and v_gender not in ('girl', 'boy') then
    raise exception 'Unknown gender option.' using errcode = 'P0001';
  end if;

  update public.sessions set gender = v_gender where user_id = v_uid;
end $$;

revoke execute on function public.set_my_gender(text) from public, anon;
grant execute on function public.set_my_gender(text) to authenticated, service_role;
