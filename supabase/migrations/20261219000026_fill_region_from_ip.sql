-- =============================================================
-- rt: fill_my_region() saves an approximate country/city (from the
-- Worker's IP geolocation) for people who have neither, so both sides of
-- a chat see a region. Never overwrites a region that is already set.
-- =============================================================

create or replace function public.fill_my_region(p_country text, p_city text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.sessions
  set country = case when char_length(btrim(coalesce(p_country, ''))) between 2 and 64 then btrim(p_country) end,
      city    = case when char_length(btrim(coalesce(p_city, ''))) between 1 and 64 then btrim(p_city) end
  where user_id = (select auth.uid())
    and country is null
    and city is null;
$$;

revoke execute on function public.fill_my_region(text, text) from public, anon;
grant execute on function public.fill_my_region(text, text) to authenticated;
