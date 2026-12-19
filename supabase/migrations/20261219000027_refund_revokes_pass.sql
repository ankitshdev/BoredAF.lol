-- =============================================================
-- rt: a refunded Dodo payment takes its days back off the pass.
--
-- revoke_dodo_pass(payment_id) is called by the webhook on a full
-- refund.succeeded. It marks the payment refunded once (idempotent across
-- webhook retries) and moves the user's overall expiry back by that
-- payment's days (capping every pass row at the new expiry), so a single
-- pass expires now and a stacked one keeps the rest.
-- Unknown payment ids are a no-op. service_role only.
-- =============================================================

alter table public.pass_payments
  add column refunded_at timestamptz;

create or replace function public.revoke_dodo_pass(p_payment_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_days integer;
  v_new  timestamptz;
begin
  update public.pass_payments
  set refunded_at = now()
  where provider_payment_id = btrim(coalesce(p_payment_id, ''))
    and refunded_at is null
  returning user_id, days into v_user, v_days;

  if v_user is null then
    return jsonb_build_object('revoked', false);
  end if;

  select max(p.expires_at) - make_interval(days => v_days)
    into v_new
  from public.passes p
  where p.user_id = v_user;

  -- expires_at must stay after granted_at; one second later is already expired.
  update public.passes p
  set expires_at = greatest(v_new, p.granted_at + interval '1 second')
  where p.user_id = v_user
    and p.expires_at > v_new;

  return jsonb_build_object(
    'revoked', true,
    'expires_at', (select max(expires_at) from public.passes where user_id = v_user)
  );
end $$;

revoke execute on function public.revoke_dodo_pass(text) from public, anon, authenticated;
grant execute on function public.revoke_dodo_pass(text) to service_role;
