-- =============================================================
-- rt: location update policy — chat participation is the consent
--
-- The "Show me to people nearby" switch is gone: choosing to use
-- People Nearby IS the consent to share an approximate position.
-- update_location() now also requires a fresh, age-confirmed
-- session (assert_active_session) so only active participants can
-- declare a location.
-- =============================================================

create or replace function public.update_location(p_lat double precision, p_lng double precision)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;
  perform public.assert_active_session(v_uid);

  if p_lat is null or p_lng is null
     or p_lat < -90 or p_lat > 90 or p_lng < -180 or p_lng > 180 then
    raise exception 'Invalid coordinates.' using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.presence where user_id = v_uid and nearby_enabled
  ) then
    delete from public.locations where user_id = v_uid;
    return;
  end if;

  insert into public.locations (user_id, position, updated_at)
  values (v_uid, ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography, now())
  on conflict (user_id) do update
    set position   = excluded.position,
        updated_at = now();
end $$;