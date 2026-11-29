-- MPC-11660: the billing rule, enforced in the database where an amount is computed, not only in copy. ADDITIVE (two new functions); create or replace, so applying it twice is clean.
-- DRAFT: written for review; applied by manual dispatch only, after 20261129080000_mpc_11660_plans_per_case.sql.
--
-- The rule (sector page section 9): only a two-signal `removed` is billable. `unconfirmed` and `unknown` never charge.
--
--   public.mpt_removal_billable(case_id)   true only if ALL of: the case is in state 'removed'; its latest re-check event moved it to 'removed' with verdict 'removed';
--                                          and that event names BOTH signals (page_content and search_result). It re-reads the event log on purpose: the worker's
--                                          assertTransition already refuses a one-signal 'removed', and this is the second, independent check at the point of charging.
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
  select exists (
    select 1
      from public.removal_tasks t
      join lateral (
        select e.to_state, e.outcome, e.reason_code
          from public.removal_events e
         where e.case_id = t.case_id and e.check_index is not null
         order by e.check_index desc
         limit 1
      ) last on true
     where t.case_id = p_case_id
       and t.state = 'removed'
       and last.to_state = 'removed'
       and last.outcome = 'removed'
       and string_to_array(coalesce(last.reason_code, ''), '+') @> array['page_content', 'search_result']
  );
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

comment on function public.mpt_removal_billable(uuid) is 'MPC-11660. True only for a two-signal removed: state removed, latest re-check removed, both page_content and search_result named. service_role only.';
comment on function public.mpt_removal_charge(uuid[]) is 'MPC-11660. The only place a per-case amount is computed, from the active per-case row of public.plans. Counts only billable listings. service_role only.';
