-- MPC-11667g: assertions for migration 20261201150000_mpc_11667g_purge_guard_and_closed_case_sweep.sql. Throwaway database only. SYNTHETIC identities only (example.test).
-- supabase/tests/run.sh has already applied the migration once (post-baseline loop). Every check RAISES on failure; the file rolls back.
\set ON_ERROR_STOP on
begin;
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
  $$ begin if cond is distinct from true then raise exception 'ASSERTION FAILED: %', msg; end if; end $$;

-- ===== 1. applying again is clean; access is service_role only; the sweep is safe by default =====
-- 150000 applies cleanly twice; 20261201160000 (MPC-11667h) then narrows its purge guard, and the rest of this file tests that final one
\i supabase/migrations/20261201150000_mpc_11667g_purge_guard_and_closed_case_sweep.sql
\i supabase/migrations/20261201150000_mpc_11667g_purge_guard_and_closed_case_sweep.sql
\i supabase/migrations/20261201160000_mpc_11667h_removal_retention_reconcile.sql
create temp table fn_before as
  select (select prosrc from pg_proc where oid = 'public.mpt_purge_free_records(boolean, interval)'::regprocedure) as purge_fn,
         (select prosrc from pg_proc where oid = 'public.mpt_sweep_closed_case_users(boolean, interval)'::regprocedure) as sweep_fn;
\i supabase/migrations/20261201160000_mpc_11667h_removal_retention_reconcile.sql
select pg_temp.assert((select b.purge_fn is not distinct from (select prosrc from pg_proc where oid = 'public.mpt_purge_free_records(boolean, interval)'::regprocedure) from fn_before b), 'applying twice leaves the purge function as it was');
select pg_temp.assert((select (length(prosrc) - length(replace(prosrc, 'removal_authorisations au', ''))) / length('removal_authorisations au') = 2 from pg_proc where oid = 'public.mpt_purge_free_records(boolean, interval)'::regprocedure), 'MPC-11667h: both guards require a signed authorisation');
select pg_temp.assert((select b.sweep_fn is not distinct from (select prosrc from pg_proc where oid = 'public.mpt_sweep_closed_case_users(boolean, interval)'::regprocedure) from fn_before b), 'applying twice leaves the sweep as it was');
select pg_temp.assert((select (length(prosrc) - length(replace(prosrc, 't.is_open', ''))) / length('t.is_open') = 2 from pg_proc where oid = 'public.mpt_purge_free_records(boolean, interval)'::regprocedure), 'the open-case guard is in both places in the purge: the dry-run count and the delete');
select pg_temp.assert(not has_function_privilege('anon', 'public.mpt_sweep_closed_case_users(boolean, interval)', 'EXECUTE') and not has_function_privilege('authenticated', 'public.mpt_sweep_closed_case_users(boolean, interval)', 'EXECUTE'), 'anon and authenticated cannot run the sweep');
select pg_temp.assert(has_function_privilege('service_role', 'public.mpt_sweep_closed_case_users(boolean, interval)', 'EXECUTE'), 'service_role can');
select pg_temp.assert(not has_function_privilege('anon', 'public.mpt_purge_free_records(boolean, interval)', 'EXECUTE'), 'the purge is still closed to anon');
select pg_temp.assert((select (public.mpt_sweep_closed_case_users()->>'dry_run')::boolean), 'called with no arguments the sweep is a DRY RUN');
do $$ begin
  begin perform public.mpt_sweep_closed_case_users(true, interval '0 days'); raise exception 'ASSERTION FAILED: a zero grace period was accepted'; exception when raise_exception then if sqlerrm like 'ASSERTION FAILED%' then raise; end if; end;
  begin perform public.mpt_sweep_closed_case_users(true, null); raise exception 'ASSERTION FAILED: a null grace period was accepted'; exception when raise_exception then if sqlerrm like 'ASSERTION FAILED%' then raise; end if; end;
end $$;

-- ===== 2. the purge guard: four free people, each with ONE overdue scan (their last) =====
-- P1: an OPEN, AUTHORISED case past submission, so it does not hold the scan. P2: only a CLOSED case. P3: no case.
-- P4 (MPC-11667h): an OPEN case with NO signed authorisation: it must not outlive the free-scan promise, nor keep the person's row.
insert into public.users (id, email) values
  ('1166a700-0000-0000-0000-000000000009', 'unauthorised.test+11667g@example.test'),
  ('1166a700-0000-0000-0000-000000000001', 'open.test+11667g@example.test'),
  ('1166a700-0000-0000-0000-000000000002', 'closed.test+11667g@example.test'),
  ('1166a700-0000-0000-0000-000000000003', 'nocase.test+11667g@example.test');
insert into public.scans (id, user_id, email_scanned, source, report_sent_at, delivery_status, delivery_status_at) values
  ('1166a700-0000-0000-0000-0000000000a9', '1166a700-0000-0000-0000-000000000009', 'unauthorised.test+11667g@example.test', 'web_scan', now() - interval '9 days', 'delivered', now() - interval '9 days'),
  ('1166a700-0000-0000-0000-0000000000a1','1166a700-0000-0000-0000-000000000001', 'open.test+11667g@example.test',   'web_scan', now() - interval '9 days', 'delivered', now() - interval '9 days'),
  ('1166a700-0000-0000-0000-0000000000a2', '1166a700-0000-0000-0000-000000000002', 'closed.test+11667g@example.test', 'web_scan', now() - interval '9 days', 'delivered', now() - interval '9 days'),
  ('1166a700-0000-0000-0000-0000000000a3', '1166a700-0000-0000-0000-000000000003', 'nocase.test+11667g@example.test', 'web_scan', now() - interval '9 days', 'delivered', now() - interval '9 days');
insert into public.signals (id, scan_id, category, signal_type, severity, data_source) values
  ('1166a700-0000-0000-0000-0000000000b1', '1166a700-0000-0000-0000-0000000000a1', 'broker', 'synthetic', 'low', 'synthetic'),
  ('1166a700-0000-0000-0000-0000000000b2', '1166a700-0000-0000-0000-0000000000a2', 'broker', 'synthetic', 'low', 'synthetic'),
  ('1166a700-0000-0000-0000-0000000000b9', '1166a700-0000-0000-0000-0000000000a9', 'broker', 'synthetic', 'low', 'synthetic');
insert into public.removal_tasks (id, user_id, signal_id, broker_name, state) values
  ('1166a700-0000-0000-0000-0000000000c9', '1166a700-0000-0000-0000-000000000009', '1166a700-0000-0000-0000-0000000000b9', 'Spokeo', 'queued');
insert into public.removal_tasks (id, user_id, signal_id, broker_name, state, listing_url, subject_city, subject_email_hash) values
  ('1166a700-0000-0000-0000-0000000000c1', '1166a700-0000-0000-0000-000000000001', '1166a700-0000-0000-0000-0000000000b1', 'Spokeo', 'submitted', 'https://example.test/p1', 'Springfield', repeat('a', 64));
insert into public.removal_tasks (id, user_id, signal_id, broker_name, state) values
  ('1166a700-0000-0000-0000-0000000000c2', '1166a700-0000-0000-0000-000000000002', '1166a700-0000-0000-0000-0000000000b2', 'Spokeo', 'queued');
update public.removal_tasks set is_open = false, closed_at = now(), closed_reason = 'cancelled' where id = '1166a700-0000-0000-0000-0000000000c2';
insert into public.removal_authorisations (user_id, case_id, jurisdiction, scope, document_sha256, signed_at)
  select user_id, case_id, 'HK', 'discovery, removal', repeat('b', 64), now() from public.removal_tasks where id = '1166a700-0000-0000-0000-0000000000c1';
insert into public.removal_evidence (case_id, kind, r2_key, sha256)
  select case_id, 'screenshot', 'removal/11667g/p1.png', repeat('c', 64) from public.removal_tasks where id = '1166a700-0000-0000-0000-0000000000c1';
select pg_temp.assert(not exists (select 1 from public.scans s where s.id::text like '1166a700-%' and public.mpt_scan_is_kept(s)), 'fixture: no scan is held, so the purge will take all four');
do $$
declare r jsonb;
begin
  r := public.mpt_purge_free_records(true);
  perform pg_temp.assert((r->>'scans')::int = 4, 'dry run: four scans due: ' || r::text);
  perform pg_temp.assert((r->>'users')::int = 3, 'dry run: three users would go (P2 closed case only, P3 no case, P4 unauthorised case), not P1 with an authorised open case: ' || r::text);
  r := public.mpt_purge_free_records(false);
  perform pg_temp.assert((r->>'scans')::int = 4 and (r->>'users')::int = 3, 'purge: four scans, three users: ' || r::text);
  perform pg_temp.assert(not exists (select 1 from public.users where id = '1166a700-0000-0000-0000-000000000009') and not exists (select 1 from public.removal_tasks where id = '1166a700-0000-0000-0000-0000000000c9'), 'MPC-11667h: P4 and the unauthorised case are gone: it did not outlive the free-scan promise');
  perform pg_temp.assert(exists (select 1 from public.users where id = '1166a700-0000-0000-0000-000000000001'), 'P1 (open case) kept their user row');
  perform pg_temp.assert(exists (select 1 from public.removal_tasks where id = '1166a700-0000-0000-0000-0000000000c1' and is_open and signal_id is null), 'P1''s open case survived');
  perform pg_temp.assert(exists (select 1 from public.removal_evidence where r2_key = 'removal/11667g/p1.png'), 'and its evidence');
  perform pg_temp.assert(exists (select 1 from public.removal_authorisations where user_id = '1166a700-0000-0000-0000-000000000001'), 'and the signed authorisation');
  perform pg_temp.assert(not exists (select 1 from public.users where id in ('1166a700-0000-0000-0000-000000000002', '1166a700-0000-0000-0000-000000000003')), 'P2 and P3 were deleted as before');
  perform pg_temp.assert(not exists (select 1 from public.removal_tasks where id = '1166a700-0000-0000-0000-0000000000c2'), 'and P2''s closed case went with the user');
end $$;

-- ===== 3. the sweep: who is a candidate and who is not =====
-- P1 is still there with an OPEN case: not a candidate, ever. Now six more people.
insert into public.users (id, email) values
  ('1166a700-0000-0000-0000-000000000011', 's1.test+11667g@example.test'),  -- closed 40 days ago, nothing else: swept
  ('1166a700-0000-0000-0000-000000000012', 's2.test+11667g@example.test'),  -- closed 5 days ago: inside the grace period
  ('1166a700-0000-0000-0000-000000000014', 's4.test+11667g@example.test'),  -- closed long ago but owns a scan
  ('1166a700-0000-0000-0000-000000000015', 's5.test+11667g@example.test'),  -- closed long ago but has an account
  ('1166a700-0000-0000-0000-000000000016', 's6.test+11667g@example.test'),  -- no removal case at all
  ('1166a700-0000-0000-0000-000000000017', 's7.test+11667g@example.test');  -- one closed case and one open case
insert into auth.users (id, email) values ('1166a700-0000-0000-0000-000000000025', 's5.test+11667g@example.test');
insert into public.accounts (id, email) values ('1166a700-0000-0000-0000-000000000025', 's5.test+11667g@example.test');
insert into public.scans (id, user_id, email_scanned, source, report_sent_at, delivery_status, delivery_status_at) values
  ('1166a700-0000-0000-0000-0000000000a4', '1166a700-0000-0000-0000-000000000014', 's4scan.test+11667g@example.test', 'web_scan', now(), 'delivered', now());
insert into public.removal_tasks (id, user_id, broker_name, state) values
  ('1166a700-0000-0000-0000-0000000000d1', '1166a700-0000-0000-0000-000000000011', 'Spokeo', 'removed'),
  ('1166a700-0000-0000-0000-0000000000d2', '1166a700-0000-0000-0000-000000000012', 'Spokeo', 'removed'),
  ('1166a700-0000-0000-0000-0000000000d4', '1166a700-0000-0000-0000-000000000014', 'Spokeo', 'removed'),
  ('1166a700-0000-0000-0000-0000000000d5', '1166a700-0000-0000-0000-000000000015', 'Spokeo', 'removed'),
  ('1166a700-0000-0000-0000-0000000000d7', '1166a700-0000-0000-0000-000000000017', 'Spokeo', 'removed'),
  ('1166a700-0000-0000-0000-0000000000d8', '1166a700-0000-0000-0000-000000000017', 'Spokeo', 'queued');
update public.removal_tasks set is_open = false, closed_at = now() - interval '40 days', closed_reason = 'cancelled' where id in
  ('1166a700-0000-0000-0000-0000000000d1', '1166a700-0000-0000-0000-0000000000d4', '1166a700-0000-0000-0000-0000000000d5', '1166a700-0000-0000-0000-0000000000d7');
update public.removal_tasks set is_open = false, closed_at = now() - interval '5 days', closed_reason = 'cancelled' where id = '1166a700-0000-0000-0000-0000000000d2';
-- what must go with S1: an authorisation, evidence, a lead, a ledger person
insert into public.removal_authorisations (user_id, case_id, jurisdiction, scope, document_sha256, signed_at)
  select user_id, case_id, 'HK', 'removal', repeat('d', 64), now() from public.removal_tasks where id = '1166a700-0000-0000-0000-0000000000d1';
insert into public.removal_evidence (case_id, kind, r2_key, sha256)
  select case_id, 'screenshot', 'removal/11667g/s1.png', repeat('e', 64) from public.removal_tasks where id = '1166a700-0000-0000-0000-0000000000d1';
insert into public.leads (email, user_id) values ('s1.test+11667g@example.test', '1166a700-0000-0000-0000-000000000011'), ('s6.test+11667g@example.test', '1166a700-0000-0000-0000-000000000016');
select ledger.resolve_person('user_id', '1166a700-0000-0000-0000-000000000011', true) is not null as ledger_person_made \gset
select pg_temp.assert(:'ledger_person_made'::boolean, 'fixture: S1 has a ledger person');

do $$
declare r jsonb; n_log int;
begin
  -- default call = dry run: counts, deletes nothing, logs one row
  select count(*) into n_log from public.free_record_deletion_log;
  r := public.mpt_sweep_closed_case_users();
  perform pg_temp.assert((r->>'dry_run')::boolean and (r->>'users')::int = 1, 'dry run: exactly one candidate (S1): ' || r::text);
  perform pg_temp.assert(exists (select 1 from public.users where id = '1166a700-0000-0000-0000-000000000011'), 'a dry run deletes nothing');
  perform pg_temp.assert((select count(*) = n_log + 1 from public.free_record_deletion_log) and exists (select 1 from public.free_record_deletion_log where kind = 'purge_dry_run' and note like 'sweep%'), 'and logs one dry-run row that says it was the sweep');
  -- real run
  r := public.mpt_sweep_closed_case_users(false);
  perform pg_temp.assert(not (r->>'dry_run')::boolean and (r->>'users')::int = 1 and (r->>'leads')::int = 1 and (r->>'ledger_persons')::int >= 1, 'real run: one user, one lead, at least one ledger person: ' || r::text);
  perform pg_temp.assert(not exists (select 1 from public.users where id = '1166a700-0000-0000-0000-000000000011'), 'S1 is deleted');
  perform pg_temp.assert(not exists (select 1 from public.removal_tasks where id = '1166a700-0000-0000-0000-0000000000d1') and not exists (select 1 from public.removal_evidence where r2_key = 'removal/11667g/s1.png') and not exists (select 1 from public.removal_authorisations where document_sha256 = repeat('d', 64)), 'with their case, evidence rows and authorisation');
  perform pg_temp.assert(not exists (select 1 from public.leads where email = 's1.test+11667g@example.test'), 'and their lead');
  perform pg_temp.assert(exists (select 1 from public.leads where email = 's6.test+11667g@example.test'), 'another person''s lead is untouched');
  perform pg_temp.assert(not exists (select 1 from ledger.person_identifier where id_type = 'user_id' and id_value = '1166a700-0000-0000-0000-000000000011'), 'the ledger identifiers of S1 are erased');
  perform pg_temp.assert(exists (select 1 from public.free_record_deletion_log where kind = 'purge' and users_deleted = 1 and note like 'sweep%'), 'and the real run is logged');
  -- everyone else is exactly as before
  perform pg_temp.assert((select count(*) = 6 from public.users where id::text like '1166a700-%'), 'exactly P1, S2, S4, S5, S6 and S7 are still there: ' || (select count(*) from public.users where id::text like '1166a700-%'));
  perform pg_temp.assert(exists (select 1 from public.users where id = '1166a700-0000-0000-0000-000000000012'), 'S2 (closed 5 days ago): inside the grace period');
  perform pg_temp.assert(exists (select 1 from public.users where id = '1166a700-0000-0000-0000-000000000014'), 'S4 (owns a scan)');
  perform pg_temp.assert(exists (select 1 from public.users where id = '1166a700-0000-0000-0000-000000000015'), 'S5 (has an account)');
  perform pg_temp.assert(exists (select 1 from public.users where id = '1166a700-0000-0000-0000-000000000016'), 'S6 (no removal case at all): the sweep never reaches them');
  perform pg_temp.assert(exists (select 1 from public.users where id = '1166a700-0000-0000-0000-000000000017'), 'S7 (a closed case AND an open one)');
  perform pg_temp.assert(exists (select 1 from public.users where id = '1166a700-0000-0000-0000-000000000001'), 'P1 (open case)');
  -- idempotent
  r := public.mpt_sweep_closed_case_users(false);
  perform pg_temp.assert((r->>'users')::int = 0, 'a second run finds nothing: ' || r::text);
  -- a wider grace period spares S2 later; a 1 day grace period reaches S2 now
  r := public.mpt_sweep_closed_case_users(true, interval '1 day');
  perform pg_temp.assert((r->>'users')::int = 1, 'with a one-day grace period S2 becomes a candidate: ' || r::text);
  r := public.mpt_sweep_closed_case_users(true, interval '60 days');
  perform pg_temp.assert((r->>'users')::int = 0, 'with a 60-day grace period nobody is');
end $$;

-- ===== 4. one run is capped at 500 users =====
insert into public.users (id, email) select ('1166a700-0000-0000-0001-' || lpad(n::text, 12, '0'))::uuid, 'bulk' || n || '.test+11667g@example.test' from generate_series(1, 501) n;
insert into public.removal_tasks (user_id, broker_name, state, is_open, closed_at, closed_reason)
  select ('1166a700-0000-0000-0001-' || lpad(n::text, 12, '0'))::uuid, 'Spokeo', 'removed', false, now() - interval '40 days', 'cancelled' from generate_series(1, 501) n;
-- (S2 is not a candidate at the default 30-day grace, so the pool is exactly the 501)
do $$
declare r jsonb;
begin
  r := public.mpt_sweep_closed_case_users(false);
  perform pg_temp.assert((r->>'users')::int = 500, 'one run deletes at most 500 users: ' || r::text);
  perform pg_temp.assert((select count(*) = 1 from public.users where id::text like '1166a700-0000-0000-0001-%'), 'one candidate is left for the next run');
  r := public.mpt_sweep_closed_case_users(false);
  perform pg_temp.assert((r->>'users')::int = 1, 'the next run takes it: ' || r::text);
end $$;

rollback;
select 'mpc-11667g purge guard and closed-case sweep: all assertions passed';
