-- MPC-11660: assertions for 20261201110000_mpc_11660_plans_per_case.sql and 20261201110100_mpc_11660_removal_charge_gate.sql. Throwaway database only. SYNTHETIC identities only (example.test).
-- supabase/tests/run.sh has already applied both migrations once (post-baseline loop). Every check RAISES on failure; the file rolls back.
\set ON_ERROR_STOP on
begin;
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
  $$ begin if cond is distinct from true then raise exception 'ASSERTION FAILED: %', msg; end if; end $$;
create or replace function pg_temp.try_as(role_name text, stmt text) returns text language plpgsql as
  $$ begin
       execute format('set local role %I', role_name);
       begin execute stmt; exception when others then reset role; return sqlstate; end;
       reset role; return '';
     end $$;

-- ===== 0. a database with NO plans table (live, 2026-12-01): the migration creates it, seeds the four tiers and adds the per-case row =====
drop table public.plans;
\i supabase/migrations/20261201110000_mpc_11660_plans_per_case.sql
select pg_temp.assert((select string_agg(slug || ':' || billing_unit || ':' || monthly_price_cents, ',' order by sort_order) from public.plans) = 'free:month:0,basic:month:799,pro:month:1499,executive:month:4999,removal:case:0',
  'created from nothing: the four monthly tiers and the per-case row');
select pg_temp.assert((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.plans'::regclass), 'created from nothing: RLS enabled and forced');
select pg_temp.assert(pg_temp.try_as('anon', $$select stripe_price_id from public.plans$$) = '42501' and pg_temp.try_as('anon', $$select slug, billing_unit, case_cap_cents from public.plans$$) = '', 'created from nothing: anon reads the public columns only');

-- ===== 1. applying both again is clean =====
create temp table plans_before as select to_jsonb(p) as r from public.plans p;
\i supabase/migrations/20261201110000_mpc_11660_plans_per_case.sql
\i supabase/migrations/20261201110100_mpc_11660_removal_charge_gate.sql
select pg_temp.assert((select count(*) from public.plans) = (select count(*) from plans_before)
  and not exists (select 1 from public.plans p where to_jsonb(p) not in (select r from plans_before)), 'applying twice changes no plans row');

-- ===== 2. the per-case row: the decided numbers, and only here =====
select pg_temp.assert((select billing_unit || ':' || currency || ':' || first_listing_cents || ':' || additional_listing_cents || ':' || case_cap_cents || ':' || monthly_price_cents
                         from public.plans where slug = 'removal') = 'case:hkd:25000:5000:70000:0', 'removal: HK$250 first, +HK$50 each additional, HK$700 cap, no monthly price');
select pg_temp.assert((select count(*) = 4 and bool_and(billing_unit = 'month' and first_listing_cents is null and case_cap_cents is null)
                         from public.plans where slug in ('free', 'basic', 'pro', 'executive')), 'the four monthly tiers are untouched and carry no per-case numbers');
select pg_temp.assert((select bool_and(active) from public.plans where slug in ('free', 'basic', 'pro', 'executive')), 'this migration retires no monthly tier');

-- shape rules
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.plans (slug, name, monthly_price_cents, currency, scans_label, sort_order, billing_unit, first_listing_cents, additional_listing_cents) values ('c1','C',0,'hkd','x',51,'case',100,10)$$) = '23514', 'a case plan needs a cap');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.plans (slug, name, monthly_price_cents, currency, scans_label, sort_order, billing_unit, first_listing_cents, additional_listing_cents, case_cap_cents) values ('c2','C',0,'hkd','x',52,'case',100,10,99)$$) = '23514', 'the cap cannot be below the first listing');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.plans (slug, name, monthly_price_cents, currency, scans_label, sort_order, billing_unit, first_listing_cents, additional_listing_cents, case_cap_cents) values ('c3','C',500,'hkd','x',53,'case',100,10,200)$$) = '23514', 'a case plan has no monthly price');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.plans (slug, name, monthly_price_cents, currency, scans_label, sort_order, billing_unit, first_listing_cents, additional_listing_cents, case_cap_cents, stripe_price_id) values ('c4','C',0,'hkd','x',54,'case',100,10,200,'price_abc')$$) = '23514', 'a case plan holds no Stripe price id: the amount is computed');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.plans (slug, name, monthly_price_cents, currency, scans_label, sort_order, first_listing_cents) values ('m1','M',500,'usd','x',55,100)$$) = '23514', 'a monthly plan carries no per-case numbers');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.plans (slug, name, monthly_price_cents, currency, scans_label, sort_order) values ('m2','M',500,'eur','x',56)$$) = '23514', 'only usd and hkd are accepted');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.plans (slug, name, monthly_price_cents, currency, scans_label, sort_order, billing_unit) values ('m3','M',500,'usd','x',57,'year')$$) = '23514', 'billing_unit is month or case');

-- who may read
select pg_temp.assert(pg_temp.try_as('anon', $$select slug, billing_unit, currency, first_listing_cents, additional_listing_cents, case_cap_cents from public.plans$$) = '', 'anon reads the public per-case columns');
select pg_temp.assert(pg_temp.try_as('anon', $$select stripe_price_id from public.plans$$) = '42501', 'anon still cannot read stripe_price_id');
select pg_temp.assert(pg_temp.try_as('anon', $$update public.plans set first_listing_cents = 1$$) = '42501', 'anon cannot change a price');
select pg_temp.assert(pg_temp.try_as('authenticated', $$update public.plans set case_cap_cents = 1$$) = '42501', 'authenticated cannot change a price');

-- ===== 3. fixture: seven listings in one place, each in a different situation =====
insert into public.users (id, email) values ('11660000-0000-0000-0000-000000000001', 'billing.test+11660@example.test');
insert into public.scans (id, user_id, email_scanned, source, report_sent_at, delivery_status, delivery_status_at) values
  ('11660000-0000-0000-0000-0000000000a1', '11660000-0000-0000-0000-000000000001', 'case.test+11660@example.test', 'web_scan', now(), 'delivered', now());
insert into public.signals (id, scan_id, category, signal_type, severity, data_source)
  select ('11660000-0000-0000-0000-0000000000b' || n)::uuid, '11660000-0000-0000-0000-0000000000a1', 'broker', 'synthetic', 'low', 'synthetic' from generate_series(1, 7) n;
insert into public.removal_tasks (id, user_id, signal_id, broker_name)
  select ('11660000-0000-0000-0000-0000000000c' || n)::uuid, '11660000-0000-0000-0000-000000000001', ('11660000-0000-0000-0000-0000000000b' || n)::uuid, 'Spokeo' from generate_series(1, 7) n;
-- c1..c7 -> case ids
create temp table k as select (right(id::text, 1))::int as n, case_id from public.removal_tasks where id::text like '11660000-%';
grant select on k to service_role;
create or replace function pg_temp.cid(n int) returns uuid language sql as $$ select case_id from k where k.n = $1 $$;

-- 1: removed, two signals                                  -> billable
update public.removal_tasks set state = 'removed' where case_id = pg_temp.cid(1);
insert into public.removal_events (case_id, check_index, from_state, to_state, outcome, reason_code) values (pg_temp.cid(1), 1, 'recheck_due', 'removed', 'removed', 'page_content+search_result');
-- 2: a check that saw ONE signal can only be `unknown`; the database refuses to record it as removed (MPC-11667c), so it can never be billable
select pg_temp.assert(pg_temp.try_as('service_role', format($q$insert into public.removal_events (case_id, check_index, from_state, to_state, outcome, reason_code) values (%L, 1, 'recheck_due', 'removed', 'removed', 'page_content')$q$, pg_temp.cid(2))) = '23514', 'a one-signal removed event is refused by the database');
insert into public.removal_events (case_id, check_index, from_state, to_state, outcome, reason_code) values (pg_temp.cid(2), 1, 'recheck_due', 'recheck_due', 'unknown', 'page_content');
-- 3: an unknown check, even naming both signals             -> not billable
insert into public.removal_events (case_id, check_index, from_state, to_state, outcome, reason_code) values (pg_temp.cid(3), 1, 'recheck_due', 'recheck_due', 'unknown', 'page_content+search_result');
-- 4: still submitted (unconfirmed), no check yet            -> not billable
update public.removal_tasks set state = 'submitted' where case_id = pg_temp.cid(4);
-- 5: still_listed                                            -> not billable
update public.removal_tasks set state = 'still_listed' where case_id = pg_temp.cid(5);
insert into public.removal_events (case_id, check_index, from_state, to_state, outcome, reason_code) values (pg_temp.cid(5), 1, 'recheck_due', 'still_listed', 'listed', 'page_content');
-- 6: the state cache says removed but the log has no event   -> not billable: billing reads the log, never removal_tasks.state
update public.removal_tasks set state = 'removed' where case_id = pg_temp.cid(6);
-- 7: confirmed at check 1 with two signals, then check 2 could not confirm (unknown) -> still billable: a confirmation that happened is not withdrawn by a later check
update public.removal_tasks set state = 'recheck_due' where case_id = pg_temp.cid(7);
insert into public.removal_events (case_id, check_index, from_state, to_state, outcome, reason_code) values
  (pg_temp.cid(7), 1, 'recheck_due', 'removed', 'removed', 'page_content+search_result'),
  (pg_temp.cid(7), 2, 'removed', 'recheck_due', 'unknown', 'page_content');

-- ===== 4. only a two-signal removed is billable =====
select pg_temp.assert(public.mpt_removal_billable(pg_temp.cid(1)), 'two signals, removed: billable');
select pg_temp.assert(not public.mpt_removal_billable(pg_temp.cid(2)), 'one signal (unknown): never billable');
select pg_temp.assert(not public.mpt_removal_billable(pg_temp.cid(3)), 'unknown verdict: never billable');
select pg_temp.assert(not public.mpt_removal_billable(pg_temp.cid(4)), 'submitted, unconfirmed: never billable');
select pg_temp.assert(not public.mpt_removal_billable(pg_temp.cid(5)), 'still listed: never billable');
select pg_temp.assert(not public.mpt_removal_billable(pg_temp.cid(6)), 'state says removed but no billable event on record: never billable');
select pg_temp.assert(public.mpt_removal_billable(pg_temp.cid(7)), 'a confirmation that happened is not withdrawn by a later unknown check');
select pg_temp.assert(not public.mpt_removal_billable('00000000-0000-0000-0000-00000000dead'), 'an unknown case id is not billable');
select pg_temp.assert(not public.mpt_removal_billable(null), 'billable(null) is false');

-- ===== 5. the amount: first + (n - 1) * additional, capped; unbillable listings add nothing =====
select pg_temp.assert((public.mpt_removal_charge(array[pg_temp.cid(1)])->>'amount_cents')::int = 25000, 'one confirmed listing: HK$250');
select pg_temp.assert((public.mpt_removal_charge(array[pg_temp.cid(2), pg_temp.cid(3), pg_temp.cid(4), pg_temp.cid(5), pg_temp.cid(6)])->>'amount_cents')::int = 0
  and (public.mpt_removal_charge(array[pg_temp.cid(2), pg_temp.cid(3), pg_temp.cid(4), pg_temp.cid(5), pg_temp.cid(6)])->>'billable')::int = 0, 'five listings, none confirmed by two signals: nothing is charged');
select pg_temp.assert(public.mpt_removal_charge(array[pg_temp.cid(1), pg_temp.cid(2), pg_temp.cid(4)]) =
  '{"plan":"removal","currency":"hkd","listings":3,"billable":1,"not_billable":2,"amount_cents":25000,"capped":false}'::jsonb, 'three listings, one confirmed: HK$250 and the report says why not more');
select pg_temp.assert((public.mpt_removal_charge(array[pg_temp.cid(1), pg_temp.cid(1)])->>'listings')::int = 1, 'the same listing twice counts once');
select pg_temp.assert((public.mpt_removal_charge('{}')->>'amount_cents')::int = 0 and (public.mpt_removal_charge(null)->>'amount_cents')::int = 0, 'no listings: nothing to charge');

-- two and three confirmed listings: make 2 and 3 genuinely confirmed with a two-signal removed event
update public.removal_tasks set state = 'removed' where case_id in (pg_temp.cid(2), pg_temp.cid(3));
insert into public.removal_events (case_id, check_index, from_state, to_state, outcome, reason_code) values
  (pg_temp.cid(2), 2, 'recheck_due', 'removed', 'removed', 'page_content+search_result'),
  (pg_temp.cid(3), 2, 'recheck_due', 'removed', 'removed', 'page_content+search_result');
select pg_temp.assert((public.mpt_removal_charge(array[pg_temp.cid(1), pg_temp.cid(2)])->>'amount_cents')::int = 30000, 'two confirmed: HK$250 + HK$50 = HK$300');
select pg_temp.assert((public.mpt_removal_charge(array[pg_temp.cid(1), pg_temp.cid(2), pg_temp.cid(3), pg_temp.cid(4)])->>'amount_cents')::int = 35000, 'three confirmed of four: HK$350, the unconfirmed one adds nothing');

-- the cap: lower it inside this transaction so three confirmed listings exceed it
update public.plans set case_cap_cents = 32000 where slug = 'removal';
select pg_temp.assert((public.mpt_removal_charge(array[pg_temp.cid(1), pg_temp.cid(2), pg_temp.cid(3)])) @> '{"amount_cents":32000,"capped":true}'::jsonb, 'the cap holds: never more than the per-case maximum');
update public.plans set case_cap_cents = 70000 where slug = 'removal';

-- the amount follows the data, not code: change the numbers, the charge changes
update public.plans set first_listing_cents = 40000, additional_listing_cents = 1000 where slug = 'removal';
select pg_temp.assert((public.mpt_removal_charge(array[pg_temp.cid(1), pg_temp.cid(2), pg_temp.cid(3)])->>'amount_cents')::int = 42000, 'the amount is read from public.plans');
update public.plans set first_listing_cents = 25000, additional_listing_cents = 5000 where slug = 'removal';

-- ===== 6. fail closed =====
update public.plans set active = false where billing_unit = 'case';
select pg_temp.assert(pg_temp.try_as('service_role', format('select public.mpt_removal_charge(array[%L::uuid])', pg_temp.cid(1))) = 'P0001', 'no active per-case plan: the charge function refuses, it does not invent a price');
update public.plans set active = true where billing_unit = 'case';

select pg_temp.assert(pg_temp.try_as('anon', format('select public.mpt_removal_charge(array[%L::uuid])', pg_temp.cid(1))) = '42501', 'anon cannot compute a charge');
select pg_temp.assert(pg_temp.try_as('authenticated', format('select public.mpt_removal_charge(array[%L::uuid])', pg_temp.cid(1))) = '42501', 'authenticated cannot compute a charge');
select pg_temp.assert(pg_temp.try_as('anon', format('select public.mpt_removal_billable(%L::uuid)', pg_temp.cid(1))) = '42501', 'anon cannot ask whether a case is billable');
select pg_temp.assert(pg_temp.try_as('authenticated', format('select public.mpt_removal_billable(%L::uuid)', pg_temp.cid(1))) = '42501', 'authenticated cannot ask whether a case is billable');
select pg_temp.assert(pg_temp.try_as('service_role', format('select public.mpt_removal_charge(array[%L::uuid])', pg_temp.cid(1))) = '', 'service_role can');

rollback;
\echo OK mpc-11660-plans-per-case-and-charge
