-- MPC-11667f: assertions for migration 20261201140000_mpc_11667f_scan_hold_needs_authorisation.sql. Throwaway database only. SYNTHETIC identities only (example.test).
-- supabase/tests/run.sh has already applied the migration once (post-baseline loop). Every check RAISES on failure; the file rolls back.
\set ON_ERROR_STOP on
begin;
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
  $$ begin if cond is distinct from true then raise exception 'ASSERTION FAILED: %', msg; end if; end $$;

-- ===== 1. 140000 still applies cleanly; 20261201160000 (MPC-11667h) then replaces its guard, and the rest of this file tests that final one =====
\i supabase/migrations/20261201140000_mpc_11667f_scan_hold_needs_authorisation.sql
\i supabase/migrations/20261201140000_mpc_11667f_scan_hold_needs_authorisation.sql
\i supabase/migrations/20261201160000_mpc_11667h_removal_retention_reconcile.sql
create temp table fn_before as select prosrc as fn from pg_proc where oid = 'public.mpt_scan_is_kept(public.scans)'::regprocedure;
\i supabase/migrations/20261201160000_mpc_11667h_removal_retention_reconcile.sql
select pg_temp.assert((select b.fn is not distinct from (select prosrc from pg_proc where oid = 'public.mpt_scan_is_kept(public.scans)'::regprocedure) from fn_before b), 'applying twice leaves mpt_scan_is_kept as it was');
select pg_temp.assert((select prosrc like '%r.is_open%' and prosrc not like '%removed%' and prosrc like '%removal_authorisations%' from pg_proc where oid = 'public.mpt_scan_is_kept(public.scans)'::regprocedure), 'keys on r.is_open (the proof query in docs/removal-spine-merge-plan-mpc-11667c.md still returns true), names no closed state, and reads removal_authorisations');
select pg_temp.assert((select prosrc like '%interval ''30 days''%' and prosrc like '%awaiting_email%' from pg_proc where oid = 'public.mpt_scan_is_kept(public.scans)'::regprocedure), 'MPC-11667h: the hold has a 30-day cap and applies only before submission');

-- ===== 2. fixtures: two people, each with a fresh scan (so no user row is purged) and overdue scans with open cases =====
insert into public.users (id, email) values
  ('1166f000-0000-0000-0000-000000000001', 'a.test+11667f@example.test'),
  ('1166f000-0000-0000-0000-000000000002', 'b.test+11667f@example.test');
insert into public.scans (id, user_id, email_scanned, source, report_sent_at, delivery_status, delivery_status_at) values
  ('1166f000-0000-0000-0000-0000000000f1', '1166f000-0000-0000-0000-000000000001', 'fresh1.test+11667f@example.test', 'web_scan', now(), 'delivered', now()),
  ('1166f000-0000-0000-0000-0000000000f2', '1166f000-0000-0000-0000-000000000002', 'fresh2.test+11667f@example.test', 'web_scan', now(), 'delivered', now()),
  ('1166f000-0000-0000-0000-0000000000a1', '1166f000-0000-0000-0000-000000000001', 'a1.test+11667f@example.test', 'web_scan', now() - interval '9 days', 'delivered', now() - interval '9 days'),
  ('1166f000-0000-0000-0000-0000000000a2', '1166f000-0000-0000-0000-000000000001', 'a2.test+11667f@example.test', 'web_scan', now() - interval '9 days', 'delivered', now() - interval '9 days'),
  ('1166f000-0000-0000-0000-0000000000a3', '1166f000-0000-0000-0000-000000000002', 'a3.test+11667f@example.test', 'web_scan', now() - interval '9 days', 'delivered', now() - interval '9 days'),
  ('1166f000-0000-0000-0000-0000000000a4', '1166f000-0000-0000-0000-000000000001', 'a4.test+11667f@example.test', 'web_scan', now() - interval '9 days', 'delivered', now() - interval '9 days'),
  ('1166f000-0000-0000-0000-0000000000a5', '1166f000-0000-0000-0000-000000000001', 'a5.test+11667f@example.test', 'web_scan', now() - interval '9 days', 'delivered', now() - interval '9 days');
insert into public.signals (id, scan_id, category, signal_type, severity, data_source)
  select ('1166f000-0000-0000-0000-0000000000b' || n)::uuid, ('1166f000-0000-0000-0000-0000000000a' || n)::uuid, 'broker', 'synthetic', 'low', 'synthetic' from generate_series(1, 5) n;
-- cases (all open): c1 and c2 and c4 and c5 belong to person A, c3 to person B
insert into public.removal_tasks (id, user_id, signal_id, broker_name, state) values
  ('1166f000-0000-0000-0000-0000000000c1', '1166f000-0000-0000-0000-000000000001', '1166f000-0000-0000-0000-0000000000b1', 'Spokeo', 'queued'),
  ('1166f000-0000-0000-0000-0000000000c2', '1166f000-0000-0000-0000-000000000001', '1166f000-0000-0000-0000-0000000000b2', 'Spokeo', 'queued'),
  ('1166f000-0000-0000-0000-0000000000c3', '1166f000-0000-0000-0000-000000000002', '1166f000-0000-0000-0000-0000000000b3', 'Spokeo', 'queued'),
  ('1166f000-0000-0000-0000-0000000000c4', '1166f000-0000-0000-0000-000000000001', '1166f000-0000-0000-0000-0000000000b4', 'Spokeo', 'queued'),
  ('1166f000-0000-0000-0000-0000000000c5', '1166f000-0000-0000-0000-000000000001', '1166f000-0000-0000-0000-0000000000b5', 'Spokeo', 'queued');
update public.removal_tasks set is_open = false, closed_at = now(), closed_reason = 'cancelled' where id = '1166f000-0000-0000-0000-0000000000c5';
-- A has signed ONE authorisation for case c1 only; person B signed nothing. So: c1 covered; c2, c4 not (a different case's authorisation does not cover them); c3 not (no authorisation of B's own).
insert into public.removal_authorisations (user_id, case_id, jurisdiction, scope, document_sha256, signed_at)
  select user_id, case_id, 'HK', 'removal', repeat('1', 64), now() from public.removal_tasks where id = '1166f000-0000-0000-0000-0000000000c1';
select pg_temp.assert((select bool_and(delete_after <= now()) and count(*) = 5 from public.scans where id::text like '1166f000-%' and id::text not like '%f1' and id::text not like '%f2'), 'the five scans are overdue');

-- ===== 3. who holds a scan =====
select pg_temp.assert((select public.mpt_scan_is_kept(s) from public.scans s where s.id = '1166f000-0000-0000-0000-0000000000a1'), 'c1: open, authorised for this case: held');
select pg_temp.assert(not (select public.mpt_scan_is_kept(s) from public.scans s where s.id = '1166f000-0000-0000-0000-0000000000a2'), 'c2: open, but the only authorisation is for c1: not held');
select pg_temp.assert(not (select public.mpt_scan_is_kept(s) from public.scans s where s.id = '1166f000-0000-0000-0000-0000000000a3'), 'c3: another person''s authorisation does not cover it: not held');
select pg_temp.assert(not (select public.mpt_scan_is_kept(s) from public.scans s where s.id = '1166f000-0000-0000-0000-0000000000a4'), 'c4: no authorisation of its own: not held');
select pg_temp.assert(not (select public.mpt_scan_is_kept(s) from public.scans s where s.id = '1166f000-0000-0000-0000-0000000000a5'), 'c5: closed: not held');
-- an authorisation with no case covers every case of that person
insert into public.removal_authorisations (user_id, case_id, jurisdiction, scope, document_sha256, signed_at) values ('1166f000-0000-0000-0000-000000000001', null, 'HK', 'every broker', repeat('2', 64), now());
select pg_temp.assert((select public.mpt_scan_is_kept(s) from public.scans s where s.id = '1166f000-0000-0000-0000-0000000000a2'), 'c2: now covered by the person''s authorisation with no case: held');
-- MPC-11667h: authorised or not, a case from `submitted` on no longer holds its scan
update public.removal_tasks set state = 'removed' where id = '1166f000-0000-0000-0000-0000000000c2';
select pg_temp.assert(not (select public.mpt_scan_is_kept(s) from public.scans s where s.id = '1166f000-0000-0000-0000-0000000000a2'), 'c2 past submission: released, even though authorised and open');
update public.removal_tasks set state = 'queued' where id = '1166f000-0000-0000-0000-0000000000c2';
select pg_temp.assert((select public.mpt_scan_is_kept(s) from public.scans s where s.id = '1166f000-0000-0000-0000-0000000000a4'), 'c4: held as well');
select pg_temp.assert(not (select public.mpt_scan_is_kept(s) from public.scans s where s.id = '1166f000-0000-0000-0000-0000000000a3'), 'person B''s case is still not covered by person A''s authorisation');
select pg_temp.assert(not (select public.mpt_scan_is_kept(s) from public.scans s where s.id = '1166f000-0000-0000-0000-0000000000a5'), 'a closed case is still not held, authorisation or not');
-- MPC-11667h: the 30-day cap past the scan's own deletion time
update public.scans set delete_after = now() - interval '400 days' where id = '1166f000-0000-0000-0000-0000000000a1';
select pg_temp.assert(not (select public.mpt_scan_is_kept(s) from public.scans s where s.id = '1166f000-0000-0000-0000-0000000000a1'), 'past the cap even an authorised open case no longer holds its scan');
update public.scans set delete_after = now() - interval '2 days' where id = '1166f000-0000-0000-0000-0000000000a1';
-- the older reasons to keep a scan are unchanged: they do not need an authorisation
update public.scans set kept_at = now() where id = '1166f000-0000-0000-0000-0000000000a3';
select pg_temp.assert((select public.mpt_scan_is_kept(s) from public.scans s where s.id = '1166f000-0000-0000-0000-0000000000a3'), 'kept_at still keeps a scan with an unauthorised case');
update public.scans set kept_at = null where id = '1166f000-0000-0000-0000-0000000000a3';

-- ===== 4. the purge =====
do $$
declare r jsonb;
begin
  r := public.mpt_purge_expired_scans(false);
  perform pg_temp.assert(exists (select 1 from public.scans where id in ('1166f000-0000-0000-0000-0000000000a1','1166f000-0000-0000-0000-0000000000a2','1166f000-0000-0000-0000-0000000000a4')), 'the scans of the authorised open cases survived');
  perform pg_temp.assert((select count(*) = 3 from public.scans where id in ('1166f000-0000-0000-0000-0000000000a1','1166f000-0000-0000-0000-0000000000a2','1166f000-0000-0000-0000-0000000000a4')), 'all three of them');
  perform pg_temp.assert(not exists (select 1 from public.scans where id in ('1166f000-0000-0000-0000-0000000000a3','1166f000-0000-0000-0000-0000000000a5')), 'the scan of the unauthorised case and the scan of the closed case were purged');
  perform pg_temp.assert((r->>'scans')::int = 2, 'exactly two scans purged: ' || r::text);
  perform pg_temp.assert((select count(*) = 2 and bool_and(signal_id is null) from public.removal_tasks where id in ('1166f000-0000-0000-0000-0000000000c3','1166f000-0000-0000-0000-0000000000c5')), 'MPC-11667h: those two cases stay, unlinked (ON DELETE SET NULL), because each person is still here through a fresh scan');
  perform pg_temp.assert((select count(*) = 3 from public.removal_tasks where id in ('1166f000-0000-0000-0000-0000000000c1','1166f000-0000-0000-0000-0000000000c2','1166f000-0000-0000-0000-0000000000c4')), 'the authorised open cases are intact');
end $$;

rollback;
select 'mpc-11667f scan hold needs authorisation: all assertions passed';
