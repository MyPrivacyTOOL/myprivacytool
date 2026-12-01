-- MPC-11667e: assertions for migration 20261201130000_mpc_11667e_purge_keeps_user_with_open_case.sql. Throwaway database only. SYNTHETIC identities only (example.test).
-- supabase/tests/run.sh has already applied the migration once (post-baseline loop). Every check RAISES on failure; the file rolls back.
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

-- ===== 1. applying it again is clean, and access is unchanged =====
create temp table fn_before as select prosrc as fn from pg_proc where oid = 'public.mpt_purge_free_records(boolean, interval)'::regprocedure;
\i supabase/migrations/20261201130000_mpc_11667e_purge_keeps_user_with_open_case.sql
\i supabase/migrations/20261201130000_mpc_11667e_purge_keeps_user_with_open_case.sql
select pg_temp.assert((select b.fn is not distinct from (select prosrc from pg_proc where oid = 'public.mpt_purge_free_records(boolean, interval)'::regprocedure) from fn_before b), 'applying twice leaves the function as it was');
select pg_temp.assert((select (length(prosrc) - length(replace(prosrc, 't.is_open', ''))) / length('t.is_open') = 2 from pg_proc where oid = 'public.mpt_purge_free_records(boolean, interval)'::regprocedure), 'the open-case guard is in both places: the dry-run count and the delete');
select pg_temp.assert(not has_function_privilege('anon', 'public.mpt_purge_free_records(boolean, interval)', 'EXECUTE'), 'anon cannot run the purge');
select pg_temp.assert(not has_function_privilege('authenticated', 'public.mpt_purge_free_records(boolean, interval)', 'EXECUTE'), 'authenticated cannot run the purge');
select pg_temp.assert(has_function_privilege('service_role', 'public.mpt_purge_free_records(boolean, interval)', 'EXECUTE'), 'service_role can');

-- ===== 2. fixtures: three free people, each with ONE overdue scan (their last), so the purge would delete the user row =====
-- U1 has an OPEN case already past submission (so its scan is released), plus evidence and a signed authorisation. U2's only case is CLOSED. U3 has no case.
insert into public.users (id, email) values
  ('1166e000-0000-0000-0000-000000000001', 'open.test+11667e@example.test'),
  ('1166e000-0000-0000-0000-000000000002', 'closed.test+11667e@example.test'),
  ('1166e000-0000-0000-0000-000000000003', 'nocase.test+11667e@example.test');
insert into public.scans (id, user_id, email_scanned, source, report_sent_at, delivery_status, delivery_status_at) values
  ('1166e000-0000-0000-0000-0000000000a1', '1166e000-0000-0000-0000-000000000001', 'open.test+11667e@example.test',   'web_scan', now() - interval '9 days', 'delivered', now() - interval '9 days'),
  ('1166e000-0000-0000-0000-0000000000a2', '1166e000-0000-0000-0000-000000000002', 'closed.test+11667e@example.test', 'web_scan', now() - interval '9 days', 'delivered', now() - interval '9 days'),
  ('1166e000-0000-0000-0000-0000000000a3', '1166e000-0000-0000-0000-000000000003', 'nocase.test+11667e@example.test', 'web_scan', now() - interval '9 days', 'delivered', now() - interval '9 days');
insert into public.signals (id, scan_id, category, signal_type, severity, data_source) values
  ('1166e000-0000-0000-0000-0000000000b1', '1166e000-0000-0000-0000-0000000000a1', 'broker', 'synthetic', 'low', 'synthetic'),
  ('1166e000-0000-0000-0000-0000000000b2', '1166e000-0000-0000-0000-0000000000a2', 'broker', 'synthetic', 'low', 'synthetic');
insert into public.removal_tasks (id, user_id, signal_id, broker_name, state) values
  ('1166e000-0000-0000-0000-0000000000c1', '1166e000-0000-0000-0000-000000000001', '1166e000-0000-0000-0000-0000000000b1', 'Spokeo', 'submitted'),
  ('1166e000-0000-0000-0000-0000000000c2', '1166e000-0000-0000-0000-000000000002', '1166e000-0000-0000-0000-0000000000b2', 'Spokeo', 'submitted');
update public.removal_tasks set is_open = false, closed_at = now(), closed_reason = 'cancelled' where id = '1166e000-0000-0000-0000-0000000000c2';
insert into public.removal_authorisations (user_id, case_id, jurisdiction, scope, document_sha256, signed_at)
  values ('1166e000-0000-0000-0000-000000000001', null, 'HK', 'every broker in the pilot', repeat('f', 64), now());
insert into public.removal_evidence (case_id, kind, r2_key, sha256)
  select case_id, 'screenshot', 'removal/11667e/test.png', repeat('9', 64) from public.removal_tasks where id = '1166e000-0000-0000-0000-0000000000c1';
select pg_temp.assert((select bool_and(delete_after <= now()) and count(*) = 3 from public.scans where id::text like '1166e000-%'), 'all three scans are overdue');
select pg_temp.assert(not exists (select 1 from public.scans s where s.id::text like '1166e000-%' and public.mpt_scan_is_kept(s)), 'none of the three scans is held by a case (U1 is past submission, U2 is closed, U3 has none)');

-- ===== 3. the dry run counts the right users =====
do $$
declare r jsonb;
begin
  r := public.mpt_purge_free_records(true);
  perform pg_temp.assert((r->>'scans')::int = 3, 'dry run: three scans due: ' || r::text);
  perform pg_temp.assert((r->>'users')::int = 2, 'dry run: two users would be deleted (U2 closed case, U3 no case), not U1 with an open case: ' || r::text);
  perform pg_temp.assert((select count(*) = 3 from public.scans where id::text like '1166e000-%'), 'a dry run deletes nothing');
end $$;

-- ===== 4. the real purge: U1 stays with everything, U2 and U3 go =====
do $$
declare r jsonb;
begin
  r := public.mpt_purge_free_records(false);
  perform pg_temp.assert((r->>'scans')::int = 3, 'three scans purged: ' || r::text);
  perform pg_temp.assert((r->>'users')::int = 2, 'two users deleted: ' || r::text);
  perform pg_temp.assert(not exists (select 1 from public.scans where id::text like '1166e000-%'), 'all three scans are gone');
  perform pg_temp.assert(exists (select 1 from public.users where id = '1166e000-0000-0000-0000-000000000001'), 'U1 (open case) kept their user row');
  perform pg_temp.assert(exists (select 1 from public.removal_tasks where id = '1166e000-0000-0000-0000-0000000000c1' and signal_id is null and is_open), 'U1''s open case survived, unlinked from its scan');
  perform pg_temp.assert(exists (select 1 from public.removal_evidence where r2_key = 'removal/11667e/test.png'), 'its evidence survived');
  perform pg_temp.assert(exists (select 1 from public.removal_authorisations where user_id = '1166e000-0000-0000-0000-000000000001'), 'and so did the signed authorisation');
  perform pg_temp.assert(not exists (select 1 from public.users where id = '1166e000-0000-0000-0000-000000000002'), 'U2 (only a closed case) was deleted as before');
  perform pg_temp.assert(not exists (select 1 from public.removal_tasks where id = '1166e000-0000-0000-0000-0000000000c2'), 'and the closed case went with the user (erasure)');
  perform pg_temp.assert(not exists (select 1 from public.users where id = '1166e000-0000-0000-0000-000000000003'), 'U3 (no case) was deleted as before');
end $$;

-- ===== 5. the interim entry point behaves the same =====
select pg_temp.assert(pg_temp.try_as('service_role', 'select public.mpt_purge_expired_scans(true)') = '', 'mpt_purge_expired_scans still delegates and runs for service_role');

rollback;
select 'mpc-11667e purge user guard: all assertions passed';
