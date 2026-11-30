-- MPC-11660: the billing rule, enforced in the database where an amount is computed, not only in copy. ADDITIVE (two new functions); create or replace, so applying it twice is clean.
-- DRAFT: written for review; applied by manual dispatch only, after 20261201010000_mpc_11660_plans_per_case.sql and after 20261129100000_mpc_11667c_removal_spine_reconcile.sql (it reads removal_events.billable).
--
-- The rule (sector page section 9): only a two-signal `removed` is billable. `unconfirmed` and `unknown` never charge.
--
--   public.mpt_removal_billable(case_id)   true only if the case still exists AND the log holds an event with removal_events.billable = true: a `removed` event that names BOTH signals
--                                          (page_content and search_result), the stored column main's MPC-11667c added. It reads the event log and never removal_tasks.state, which is only
--                                          a cache (MPC-11667c: "Billing must read billable, never removal_tasks.state"). A later unknown or listed check does not withdraw a confirmation
--                                          that happened; a refund for a listing found still live is a Terms 6.5 matter, not this function's. It does not record that a case was charged:
--                                          the charge step must charge each case once (there is no ledger yet).
--   public.mpt_removal_charge(case_ids[])  the ONLY place a per-case amount is computed. `case_ids` are the listings of one buyer's case. It counts the billable ones and prices
--                                          them from the active per-case row of public.plans: first + (n - 1) * additional, never more than the cap; 0 when none is billable.
--                                          It raises when no active per-case plan exists. It never falls back to a typed-in price.
--   A charge step (Stripe or otherwise) must take its amount from mpt_removal_charge and from nothing else. Both functions are service_role only.
--
-- ROLLBACK (nothing depends on them yet):
--   drop function if exists public.mpt_removal_charge(uuid[]);
--   drop function if exists public.mpt_removal_billable(uuid);

create or replace function public.mpt_removal_billable(p_case_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.removal_tasks t where t.case_id = p_case_id)
     and exists (select 1 from public.removal_events e where e.case_id = p_case_id and e.billable);
$$;

create or replace function public.mpt_removal_charge(p_case_ids uuid[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_plan     public.plans%rowtype;
  v_ids      uuid[];
  v_total    integer;
  v_billable integer;
  v_raw      bigint;
  v_amount   bigint;
begin
  select * into v_plan from public.plans where billing_unit = 'case' and active order by sort_order limit 1;
  if not found then
    raise exception 'no active per-case plan in public.plans: refusing to price a removal' using errcode = 'P0001';
  end if;

  select coalesce(array_agg(distinct i), '{}') into v_ids from unnest(coalesce(p_case_ids, '{}')) as i where i is not null;
  v_total := cardinality(v_ids);
  select count(*) into v_billable from unnest(v_ids) as i where public.mpt_removal_billable(i);

  if v_billable = 0 then
    v_raw := 0;
  else
    v_raw := v_plan.first_listing_cents::bigint + (v_billable - 1)::bigint * v_plan.additional_listing_cents::bigint;
  end if;
  v_amount := least(v_raw, v_plan.case_cap_cents);

  return jsonb_build_object(
    'plan', v_plan.slug,
    'currency', v_plan.currency,
    'listings', v_total,
    'billable', v_billable,
    'not_billable', v_total - v_billable,
    'amount_cents', v_amount,
    'capped', v_raw > v_plan.case_cap_cents
  );
end $$;

revoke all on function public.mpt_removal_billable(uuid) from public, anon, authenticated;
revoke all on function public.mpt_removal_charge(uuid[]) from public, anon, authenticated;
grant execute on function public.mpt_removal_billable(uuid) to service_role;
grant execute on function public.mpt_removal_charge(uuid[]) to service_role;

comment on function public.mpt_removal_billable(uuid) is 'MPC-11660. True only if the case exists and its log holds a billable event (a two-signal removed, removal_events.billable). Never reads removal_tasks.state. service_role only.';
comment on function public.mpt_removal_charge(uuid[]) is 'MPC-11660. The only place a per-case amount is computed, from the active per-case row of public.plans. Counts only billable listings. service_role only.';
