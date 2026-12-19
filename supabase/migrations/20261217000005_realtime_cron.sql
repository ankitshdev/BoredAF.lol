-- =============================================================
-- rt: realtime publication + scheduled cleanup
--
-- Realtime delivers postgres_changes events to subscribed
-- clients; Supabase Realtime authorizes each event against the
-- subscriber's RLS SELECT policies, so users only ever receive
-- rows they are allowed to see (chat requests addressed to them,
-- their own conversations/messages, discoverable presence).
-- =============================================================

do $$
declare
  t text;
begin
  foreach t in array array['presence', 'chat_requests', 'matches', 'messages'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- Scheduled cleanup (retention policy documented in migration 3
-- and the README). pg_cron runs jobs as the database superuser.
-- Note: pg_cron is not relocatable; it always installs into its
-- own "cron" schema, hence the two-part name.
select cron.schedule(
  'rt-cleanup-stale-data',
  '*/5 * * * *',
  $cron$ select public.cleanup_stale_data(); $cron$
);
