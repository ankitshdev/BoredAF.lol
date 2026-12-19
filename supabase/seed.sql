-- =============================================================
-- rt: seed
--
-- No fake users, simulated activity or hardcoded locations. Create
-- real test users by opening the app in two browsers / devices.
--
-- Local-only test switch for Weekly Pass features: production keeps
-- the migration default (false) so clients cannot self-grant a pass
-- until Stripe Checkout / admin grants are wired up.
-- =============================================================

update public.app_settings
set value = 'true'::jsonb, updated_at = now()
where key = 'allow_dev_pass_activation';
