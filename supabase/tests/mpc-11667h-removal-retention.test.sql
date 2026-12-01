-- MPC-11667h: assertions for migration 20261201160000_mpc_11667h_removal_retention_reconcile.sql (the "no name" retention design; it replaces the MPC-11671 trigger design that is on production).
-- Throwaway database only. SYNTHETIC identities only (example.test).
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

-- ===== 1. applying it again is clean =====
create temp table shape_before as
  select (select prosrc from pg_proc where oid = 'public.mpt_scan_is_kept(public.scans)'::regprocedure) as fn,
         (select string_agg(column_name || ':' || is_nullable || ':' || data_type, ',' order by column_name) from information_schema.columns where table_schema = 'public' and table_name = 'removal_tasks') as cols,
         (select string_agg(conname || ':' || pg_get_constraintdef(oid), ',' order by conname) from pg_constraint where conrelid = 'public.removal_tasks'::regclass) as cons;
\i supabase/migrations/20261201160000_mpc_11667h_removal_retention_reconcile.sql
\i supabase/migrations/20261201160000_mpc_11667h_removal_retention_reconcile.sql
select pg_temp.assert((select b.fn is not distinct from (select prosrc from pg_proc where oid = 'public.mpt_scan_is_kept(public.scans)'::regprocedure) from shape_before b), 'applying twice leaves mpt_scan_is_kept as it was');
select pg_temp.assert((select b.cols is not distinct from (select string_agg(column_name || ':' || is_nullable || ':' || data_type, ',' order by column_name) from information_schema.columns where table_schema = 'public' and table_name = 'removal_tasks') from shape_before b), 'applying twice leaves every removal_tasks column as it was');
select pg_temp.assert((select b.cons is not distinct from (select string_agg(conname || ':' || pg_get_constraintdef(oid), ',' order by conname) from pg_constraint where conrelid = 'public.removal_tasks'::regclass) from shape_before b), 'applying twice leaves every removal_tasks constraint as it was');

-- ===== 2. structure =====
select pg_temp.assert((select is_nullable = 'YES' from information_schema.columns where table_schema = 'public' and table_name = 'removal_tasks' and column_name = 'signal_id'), 'signal_id is nullable');
select pg_temp.assert((select confdeltype = 'n' from pg_constraint where conrelid = 'public.removal_tasks'::regclass and conname = 'removal_tasks_signal_id_fkey'), 'the signal foreign key is ON DELETE SET NULL');
select pg_temp.assert((select confdeltype = 'c' from pg_constraint where conrelid = 'public.removal_tasks'::regclass and conname = 'removal_tasks_user_id_fkey'), 'the user foreign key is still ON DELETE CASCADE (erasing a person erases their cases)');
select pg_temp.assert((select count(*) = 2 from information_schema.columns where table_schema = 'public' and table_name = 'removal_tasks' and column_name in ('subject_city', 'subject_email_hash')), 'the two re-check identifier columns exist');
select pg_temp.assert(not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'removal_tasks' and column_name ~* 'name$' and column_name not in ('broker_name')), 'no person-name column was added to the case');
select pg_temp.assert(not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'removal_tasks' and column_name = 'subject_name'), 'subject_name is gone: no name is stored on the case');
select pg_temp.assert(not exists (select 1 from pg_trigger where tgrelid = 'public.removal_tasks'::regclass and tgname = 'removal_tasks_standalone') and not exists (select 1 from pg_proc where proname = 'removal_tasks_standalone'), 'the MPC-11671 detaching trigger and its function are gone');
select pg_temp.assert((select count(*) = 1 from pg_trigger where tgrelid = 'public.removal_tasks'::regclass and tgname = 'removal_tasks_clear_identifiers' and not tgisinternal), 'the clear-on-close trigger exists once');
select pg_temp.assert((select prosrc like '%r.is_open%' and prosrc not like '%removed%' from pg_proc where oid = 'public.mpt_scan_is_kept(public.scans)'::regprocedure), 'the guard keys on r.is_open and names no closed state (the proof query in docs/removal-spine-merge-plan-mpc-11667c.md still returns true)');

-- ===== 3. fixtures: two people, each with a fresh scan (so the purge keeps their user rows) and overdue scans with cases =====
insert into public.users (id, email) values
  ('1166d000-0000-0000-0000-000000000001', 'authorised.test+11667d@example.test'),
  ('1166d000-0000-0000-0000-000000000002', 'unauthorised.test+11667d@example.test');
insert into public.scans (id, user_id, email_scanned, source, report_sent_at, delivery_status, delivery_status_at) values
  ('1166d000-0000-0000-0000-0000000000f1', '1166d000-0000-0000-0000-000000000001', 'fresh1.test+11667d@example.test', 'web_scan', now(), 'delivered', now()),
  ('1166d000-0000-0000-0000-0000000000f2', '1166d000-0000-0000-0000-000000000002', 'fresh2.test+11667d@example.test', 'web_scan', now(), 'delivered', now()),
  ('1166d000-0000-0000-0000-0000000000a1', '1166d000-0000-0000-0000-000000000001', 'a1.test+11667d@example.test', 'web_scan', now() - interval '9 days', 'delivered', now() - interval '9 days'),
  ('1166d000-0000-0000-0000-0000000000a2', '1166d000-0000-0000-0000-000000000002', 'a2.test+11667d@example.test', 'web_scan', now() - interval '9 days', 'delivered', now() - interval '9 days'),
  ('1166d000-0000-0000-0000-0000000000a3', '1166d000-0000-0000-0000-000000000001', 'a3.test+11667d@example.test', 'web_scan', now() - interval '9 days', 'delivered', now() - interval '9 days'),
  ('1166d000-0000-0000-0000-0000000000a4', '1166d000-0000-0000-0000-000000000001', 'a4.test+11667d@example.test', 'web_scan', now() - interval '9 days', 'delivered', now() - interval '9 days'),
  ('1166d000-0000-0000-0000-0000000000a5', '1166d000-0000-0000-0000-000000000001', 'a5.test+11667d@example.test', 'web_scan', now() - interval '9 days', 'delivered', now() - interval '9 days');
-- A4 is far past its deletion time (more than the 30-day cap)
update public.scans set delete_after = now() - interval '40 days' where id = '1166d000-0000-0000-0000-0000000000a4';
select pg_temp.assert((select bool_and(delete_after <= now()) from public.scans where id::text in ('1166d000-0000-0000-0000-0000000000a1','1166d000-0000-0000-0000-0000000000a2','1166d000-0000-0000-0000-0000000000a3','1166d000-0000-0000-0000-0000000000a4','1166d000-0000-0000-0000-0000000000a5')), 'the five scans are all overdue');
insert into public.signals (id, scan_id, category, signal_type, severity, data_source)
  select ('1166d000-0000-0000-0000-0000000000b' || n)::uuid, ('1166d000-0000-0000-0000-0000000000a' || n)::uuid, 'broker', 'synthetic', 'low', 'synthetic' from generate_series(1, 5) n;
-- cases: 1 queued+authorised (held), 2 queued but the person never authorised (not held), 3 submitted (released), 4 queued but past the cap (released), 5 queued but closed (released)
insert into public.removal_tasks (id, user_id, signal_id, broker_name, state) values
  ('1166d000-0000-0000-0000-0000000000c1', '1166d000-0000-0000-0000-000000000001', '1166d000-0000-0000-0000-0000000000b1', 'Spokeo', 'queued'),
  ('1166d000-0000-0000-0000-0000000000c2', '1166d000-0000-0000-0000-000000000002', '1166d000-0000-0000-0000-0000000000b2', 'Spokeo', 'queued'),
  ('1166d000-0000-0000-0000-0000000000c3', '1166d000-0000-0000-0000-000000000001', '1166d000-0000-0000-0000-0000000000b3', 'Spokeo', 'submitted'),
  ('1166d000-0000-0000-0000-0000000000c4', '1166d000-0000-0000-0000-000000000001', '1166d000-0000-0000-0000-0000000000b4', 'Spokeo', 'queued'),
  ('1166d000-0000-0000-0000-0000000000c5', '1166d000-0000-0000-0000-000000000001', '1166d000-0000-0000-0000-0000000000b5', 'Spokeo', 'queued');
update public.removal_tasks set is_open = false, closed_at = now(), closed_reason = 'cancelled' where id = '1166d000-0000-0000-0000-0000000000c5';
-- person 1 has signed an authorisation that covers every case of theirs; person 2 has signed nothing
insert into public.removal_authorisations (user_id, case_id, jurisdiction, scope, document_sha256, signed_at)
  values ('1166d000-0000-0000-0000-000000000001', null, 'HK', 'every broker in the pilot', repeat('d', 64), now());
insert into public.removal_evidence (case_id, kind, r2_key, sha256)
  select case_id, 'screenshot', 'removal/11667h/test.png', repeat('e', 64) from public.removal_tasks where id = '1166d000-0000-0000-0000-0000000000c3';

-- ===== 4. who holds a scan =====
select pg_temp.assert((select public.mpt_scan_is_kept(s) from public.scans s where s.id = '1166d000-0000-0000-0000-0000000000a1'), 'A1: open, authorised, before submission: held');
select pg_temp.assert(not (select public.mpt_scan_is_kept(s) from public.scans s where s.id = '1166d000-0000-0000-0000-0000000000a2'), 'A2: no signed authorisation: not held');
select pg_temp.assert(not (select public.mpt_scan_is_kept(s) from public.scans s where s.id = '1166d000-0000-0000-0000-0000000000a3'), 'A3: submitted: released');
select pg_temp.assert(not (select public.mpt_scan_is_kept(s) from public.scans s where s.id = '1166d000-0000-0000-0000-0000000000a4'), 'A4: more than 30 days past its deletion time: released');
select pg_temp.assert(not (select public.mpt_scan_is_kept(s) from public.scans s where s.id = '1166d000-0000-0000-0000-0000000000a5'), 'A5: closed: released');
-- exactly at the edge of the cap
update public.scans set delete_after = now() - interval '29 days' where id = '1166d000-0000-0000-0000-0000000000a4';
select pg_temp.assert((select public.mpt_scan_is_kept(s) from public.scans s where s.id = '1166d000-0000-0000-0000-0000000000a4'), '29 days past its deletion time the hold still applies');
update public.scans set delete_after = now() - interval '40 days' where id = '1166d000-0000-0000-0000-0000000000a4';
-- the older reasons to keep a scan are unchanged, including for a case that would not hold it
update public.scans set kept_at = now() where id = '1166d000-0000-0000-0000-0000000000a3';
select pg_temp.assert((select public.mpt_scan_is_kept(s) from public.scans s where s.id = '1166d000-0000-0000-0000-0000000000a3'), 'kept_at still keeps a scan');
update public.scans set kept_at = null where id = '1166d000-0000-0000-0000-0000000000a3';

-- ===== 5. the purge: A1 stays, the rest go, and no case goes with its scan =====
do $$
declare r jsonb;
begin
  r := public.mpt_purge_expired_scans(false);
  perform pg_temp.assert(exists (select 1 from public.scans where id = '1166d000-0000-0000-0000-0000000000a1'), 'A1 survived the purge');
  perform pg_temp.assert(not exists (select 1 from public.scans where id in ('1166d000-0000-0000-0000-0000000000a2','1166d000-0000-0000-0000-0000000000a3','1166d000-0000-0000-0000-0000000000a4','1166d000-0000-0000-0000-0000000000a5')), 'A2 to A5 were purged');
  perform pg_temp.assert((r->>'scans')::int = 4, 'exactly four scans were purged: ' || r::text);
  perform pg_temp.assert((select count(*) = 5 from public.removal_tasks where id::text like '1166d000-%'), 'all five cases are still there');
  perform pg_temp.assert((select signal_id is not null from public.removal_tasks where id = '1166d000-0000-0000-0000-0000000000c1'), 'the held case is still linked to its scan');
  perform pg_temp.assert((select count(*) = 4 and bool_and(signal_id is null) from public.removal_tasks where id::text in ('1166d000-0000-0000-0000-0000000000c2','1166d000-0000-0000-0000-0000000000c3','1166d000-0000-0000-0000-0000000000c4','1166d000-0000-0000-0000-0000000000c5')), 'the four cases whose scans were purged are unlinked, not deleted');
  perform pg_temp.assert(exists (select 1 from public.removal_evidence e join public.removal_tasks t using (case_id) where t.id = '1166d000-0000-0000-0000-0000000000c3'), 'the submitted case kept its evidence rows');
  perform pg_temp.assert(exists (select 1 from public.removal_authorisations where user_id = '1166d000-0000-0000-0000-000000000001'), 'and the person kept their signed authorisation');
end $$;

-- ===== 6. the minimum re-check identifiers, and the shape checks on them =====
select pg_temp.assert(pg_temp.try_as('service_role', $q$update public.removal_tasks set subject_city = 'Hong Kong', subject_email_hash = repeat('a', 64) where id = '1166d000-0000-0000-0000-0000000000c3'$q$) = '', 'city and an email hash can be stored on the case');
select pg_temp.assert(pg_temp.try_as('service_role', $q$update public.removal_tasks set subject_email_hash = 'person@example.test' where id = '1166d000-0000-0000-0000-0000000000c3'$q$) = '23514', 'an address is refused: only a hex hash fits');
select pg_temp.assert(pg_temp.try_as('service_role', $q$update public.removal_tasks set subject_email_hash = repeat('A', 64) where id = '1166d000-0000-0000-0000-0000000000c3'$q$) = '23514', 'a hash must be lower-case hex');
select pg_temp.assert(pg_temp.try_as('service_role', $q$update public.removal_tasks set subject_city = '' where id = '1166d000-0000-0000-0000-0000000000c3'$q$) = '23514', 'an empty city is refused');
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_tasks (user_id, signal_id, broker_name) values ('1166d000-0000-0000-0000-000000000001', null, 'Spokeo')$q$) = '', 'a case with no scan link can be created (the case outlives its scan)');
select pg_temp.assert(pg_temp.try_as('anon', 'select subject_city from public.removal_tasks') = '42501', 'anon cannot read the new columns');
select pg_temp.assert(pg_temp.try_as('authenticated', 'select subject_email_hash from public.removal_tasks') = '42501', 'authenticated cannot read them either');

-- ===== 6b. closing a case clears its identifiers =====
insert into public.removal_tasks (id, user_id, signal_id, broker_name, state, subject_city, subject_email_hash)
  values ('1166d000-0000-0000-0000-0000000000d1', '1166d000-0000-0000-0000-000000000001', null, 'Spokeo', 'removed', 'Hong Kong', repeat('b', 64));
select pg_temp.assert((select subject_city = 'Hong Kong' and subject_email_hash = repeat('b', 64) from public.removal_tasks where id = '1166d000-0000-0000-0000-0000000000d1'), 'an open case keeps its identifiers');
update public.removal_tasks set is_open = false, closed_at = now(), closed_reason = 'cancelled' where id = '1166d000-0000-0000-0000-0000000000d1';
select pg_temp.assert((select subject_city is null and subject_email_hash is null from public.removal_tasks where id = '1166d000-0000-0000-0000-0000000000d1'), 'closing the case cleared both identifiers');
delete from public.removal_tasks where id = '1166d000-0000-0000-0000-0000000000d1';

-- ===== 6c. the migration REFUSES to drop subject_name while any row holds a name =====
-- Put the column back (as production has it), store a name, then run the real migration file with errors allowed and read psql's ERROR flag for its last statement.
savepoint refuse_name_drop;
alter table public.removal_tasks add column subject_name text;
insert into public.removal_tasks (id, user_id, signal_id, broker_name, subject_name) values ('1166d000-0000-0000-0000-0000000000d2', '1166d000-0000-0000-0000-000000000001', null, 'Spokeo', 'Jane Testperson');
\set ON_ERROR_STOP off
\i supabase/migrations/20261201160000_mpc_11667h_removal_retention_reconcile.sql
\set refused :ERROR
\set ON_ERROR_STOP on
rollback to savepoint refuse_name_drop;
select pg_temp.assert(:'refused' = 'true', 'the migration refused to drop subject_name while a row holds a name');
select pg_temp.assert(not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'removal_tasks' and column_name = 'subject_name'), 'and after rolling the experiment back the column is gone again');

-- ===== 6d. deleting an account still deletes the user's cases, including one with no scan =====
insert into public.users (id, email) values ('1166d000-0000-0000-0000-000000000003', 'acct.test+11667d@example.test');
insert into auth.users (id, email) values ('1166d000-0000-0000-0000-00000000acc3', 'acct.test+11667d@example.test');
insert into public.accounts (id, email) values ('1166d000-0000-0000-0000-00000000acc3', 'acct.test+11667d@example.test');
insert into public.removal_tasks (id, user_id, signal_id, broker_name) values ('1166d000-0000-0000-0000-0000000000d3', '1166d000-0000-0000-0000-000000000003', null, 'Spokeo');
do $$
declare r jsonb;
begin
  r := public.mpt_delete_account('1166d000-0000-0000-0000-00000000acc3');
  perform pg_temp.assert((r->>'account_deleted')::boolean and (r->>'removal_cases_deleted')::int = 1, 'the account was deleted and its one case counted: ' || r::text);
  perform pg_temp.assert(not exists (select 1 from public.removal_tasks where id = '1166d000-0000-0000-0000-0000000000d3'), 'the scan-less case went with the account');
end $$;

-- ===== 7. erasing a person still erases their cases, evidence and authorisations =====
delete from public.users where id = '1166d000-0000-0000-0000-000000000001';
select pg_temp.assert(not exists (select 1 from public.removal_tasks where user_id = '1166d000-0000-0000-0000-000000000001'), 'user erasure deleted the person''s cases');
select pg_temp.assert(not exists (select 1 from public.removal_evidence where r2_key = 'removal/11667h/test.png'), 'and their evidence rows');
select pg_temp.assert(not exists (select 1 from public.removal_authorisations where user_id = '1166d000-0000-0000-0000-000000000001'), 'and their authorisations');

-- ===== 8. the two rules together: a case survives its scan ONLY for a person who stays, and an unauthorised case does not make a person stay =====
-- U4 never authorised anything, U5 did. Each has one scan (their last), overdue, with an open case.
insert into public.users (id, email) values
  ('1166d000-0000-0000-0000-000000000004', 'u4.test+11667h@example.test'),
  ('1166d000-0000-0000-0000-000000000005', 'u5.test+11667h@example.test');
insert into public.scans (id, user_id, email_scanned, source, report_sent_at, delivery_status, delivery_status_at) values
  ('1166d000-0000-0000-0000-0000000000a8', '1166d000-0000-0000-0000-000000000004', 'u4.test+11667h@example.test', 'web_scan', now() - interval '9 days', 'delivered', now() - interval '9 days'),
  ('1166d000-0000-0000-0000-0000000000a9', '1166d000-0000-0000-0000-000000000005', 'u5.test+11667h@example.test', 'web_scan', now() - interval '9 days', 'delivered', now() - interval '9 days');
insert into public.signals (id, scan_id, category, signal_type, severity, data_source) values
  ('1166d000-0000-0000-0000-0000000000b8', '1166d000-0000-0000-0000-0000000000a8', 'broker', 'synthetic', 'low', 'synthetic'),
  ('1166d000-0000-0000-0000-0000000000b9', '1166d000-0000-0000-0000-0000000000a9', 'broker', 'synthetic', 'low', 'synthetic');
insert into public.removal_tasks (id, user_id, signal_id, broker_name, state) values
  ('1166d000-0000-0000-0000-0000000000c8', '1166d000-0000-0000-0000-000000000004', '1166d000-0000-0000-0000-0000000000b8', 'Spokeo', 'queued'),
  ('1166d000-0000-0000-0000-0000000000c9', '1166d000-0000-0000-0000-000000000005', '1166d000-0000-0000-0000-0000000000b9', 'Spokeo', 'submitted');
insert into public.removal_authorisations (user_id, case_id, jurisdiction, scope, document_sha256, signed_at) values ('1166d000-0000-0000-0000-000000000005', null, 'HK', 'every broker', repeat('f', 64), now());
do $$
begin
  perform public.mpt_purge_expired_scans(false);
  perform pg_temp.assert(not exists (select 1 from public.scans where id in ('1166d000-0000-0000-0000-0000000000a8','1166d000-0000-0000-0000-0000000000a9')), 'both scans were purged on schedule');
  perform pg_temp.assert(not exists (select 1 from public.users where id = '1166d000-0000-0000-0000-000000000004') and not exists (select 1 from public.removal_tasks where id = '1166d000-0000-0000-0000-0000000000c8'), 'U4 (never authorised): the person and the case are gone');
  perform pg_temp.assert(exists (select 1 from public.users where id = '1166d000-0000-0000-0000-000000000005') and exists (select 1 from public.removal_tasks where id = '1166d000-0000-0000-0000-0000000000c9' and signal_id is null and is_open), 'U5 (authorised): the person and the open case stay, unlinked from the scan');
end $$;

rollback;
select 'mpc-11667h removal retention: all assertions passed';
