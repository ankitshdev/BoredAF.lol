-- =============================================================
-- rt: local-dev pass expiry helper
--
-- Lets the local end-to-end script verify what happens when a
-- Weekly Pass expires (perks and cosmetics fall back to free
-- defaults). Gated by the same server-side dev flag as
-- activate_dev_pass(), which defaults to false in production.
-- =============================================================

create or replace function public.expire_dev_pass()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_dev     boolean := false;
  v_expired integer := 0;
begin
  if v_uid is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;
  perform public.assert_active_session(v_uid);

  select coalesce((s.value)::text::boolean, false)
    into v_dev
  from public.app_settings s
  where s.key = 'allow_dev_pass_activation';

  if coalesce(v_dev, false) is not true then
    raise exception 'Weekly Pass checkout is not available yet.' using errcode = 'P0001';
  end if;

  update public.passes p
  set expires_at = greatest(p.granted_at + interval '1 millisecond', now())
  where p.user_id = v_uid
    and p.expires_at > now();
  get diagnostics v_expired = row_count;

  return jsonb_build_object('expired', v_expired);
end $$;

revoke execute on function public.expire_dev_pass() from public, anon;
grant execute on function public.expire_dev_pass() to authenticated, service_role;
