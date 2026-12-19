-- =============================================================
-- rt: extensions
-- PostGIS          -> geographic queries for nearby discovery
-- pg_cron          -> scheduled cleanup of stale data
-- =============================================================

create extension if not exists postgis with schema extensions;
create extension if not exists pg_cron with schema extensions;
