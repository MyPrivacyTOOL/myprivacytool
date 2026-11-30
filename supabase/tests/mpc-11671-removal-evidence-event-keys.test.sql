-- MPC-11671: assertions for migration 20261129090000_mpc_11671_removal_evidence_event_keys.sql. Throwaway database only. SYNTHETIC identities only (example.test).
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
  select (select string_agg(table_name || '.' || column_name || ':' || data_type || ':' || is_nullable, ',' order by table_name, column_name)
            from information_schema.columns where table_schema = 'public' and table_name in ('removal_evidence','removal_events')) as cols,
         (select string_agg(indexname, ',' order by indexname) from pg_indexes where schemaname = 'public' and tablename like 'removal\_%') as idx,
         (select string_agg(conname, ',' order by conname) from pg_constraint where conrelid::regclass::text like 'public.removal\_%') as cons;
\i supabase/migrations/20261129090000_mpc_11671_removal_evidence_event_keys.sql
select pg_temp.assert((select b.cols is not distinct from (select string_agg(table_name || '.' || column_name || ':' || data_type || ':' || is_nullable, ',' order by table_name, column_name)
       from information_schema.columns where table_schema = 'public' and table_name in ('removal_evidence','removal_events')) from shape_before b), 'applying twice leaves every column as it was');
select pg_temp.assert((select b.idx is not distinct from (select string_agg(indexname, ',' order by indexname) from pg_indexes where schemaname = 'public' and tablename like 'removal\_%') from shape_before b), 'applying twice leaves every index as it was');
select pg_temp.assert((select b.cons is not distinct from (select string_agg(conname, ',' order by conname) from pg_constraint where conrelid::regclass::text like 'public.removal\_%') from shape_before b), 'applying twice leaves every constraint as it was');

-- ===== 2. what was added, and nothing was taken away =====
select pg_temp.assert((select count(*) = 3 from information_schema.columns where table_schema = 'public' and table_name = 'removal_evidence' and column_name in ('check_index','phase','missing_reason')), 'evidence has the three new columns');
select pg_temp.assert((select count(*) = 1 from information_schema.columns where table_schema = 'public' and table_name = 'removal_events' and column_name = 'check_index'), 'events has check_index');
select pg_temp.assert((select count(*) = 2 from information_schema.columns where table_schema = 'public' and table_name = 'removal_evidence' and column_name in ('r2_key','sha256') and is_nullable = 'YES'), 'r2_key and sha256 are nullable');
select pg_temp.assert((select count(*) = 8 from information_schema.columns where table_schema = 'public' and table_name = 'removal_evidence' and column_name in ('id','case_id','kind','r2_key','sha256','http_status','captured_at','created_at')), 'the MPC-11667 evidence columns are all still there');
select pg_temp.assert((select count(*) = 9 from information_schema.columns where table_schema = 'public' and table_name = 'removal_events' and column_name in ('id','case_id','from_state','to_state','recipe_version','duration_ms','outcome','reason_code','created_at')), 'the MPC-11667 event columns are all still there');
select pg_temp.assert((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.removal_evidence'::regclass), 'evidence: RLS still enabled and forced');
select pg_temp.assert((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.removal_events'::regclass), 'events: RLS still enabled and forced');
select pg_temp.assert(not has_table_privilege('anon', 'public.removal_evidence', 'select') and not has_table_privilege('authenticated', 'public.removal_events', 'select'), 'still service_role only');

-- ===== 3. fixture: one case =====
insert into public.users (id, email) values ('11671000-0000-0000-0000-000000000001', 'removal.test+11671@example.test');
insert into public.scans (id, user_id, email_scanned, source, report_sent_at, delivery_status, delivery_status_at) values
  ('11671000-0000-0000-0000-0000000000a1', '11671000-0000-0000-0000-000000000001', 'case.test+11671@example.test', 'web_scan', now(), 'delivered', now());
insert into public.signals (id, scan_id, category, signal_type, severity, data_source) values
  ('11671000-0000-0000-0000-0000000000b1', '11671000-0000-0000-0000-0000000000a1', 'broker', 'synthetic', 'low', 'synthetic');
insert into public.removal_tasks (id, user_id, signal_id, broker_name) values
  ('11671000-0000-0000-0000-0000000000c1', '11671000-0000-0000-0000-000000000001', '11671000-0000-0000-0000-0000000000b1', 'Spokeo');
create temp table c as select case_id from public.removal_tasks where id = '11671000-0000-0000-0000-0000000000c1';
grant select on c to service_role;

-- PostgREST answers 23505 with HTTP 409. workers/mpt-removal/lib/db.js sends plain inserts and reads that 409 as "already stored", so the 23505 refusals below are what it relies on.
-- ===== 4. evidence: stored, or says why it is not =====
-- an MPC-11667 style row (no check_index, stored) is still accepted
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_evidence (case_id, kind, r2_key, sha256) select case_id, 'screenshot', 'k/old', repeat('a',64) from c$q$) = '', 'a legacy row is accepted');
-- stored
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_evidence (case_id, check_index, phase, kind, r2_key, sha256, http_status) select case_id, 1, 'after', 'screenshot', 'k/1', repeat('b',64), 200 from c$q$) = '', 'a stored capture is accepted');
-- R2 not provisioned: no key, a hash, a reason
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_evidence (case_id, check_index, phase, kind, sha256, http_status, missing_reason) select case_id, 1, 'after', 'page_copy', repeat('c',64), 404, 'r2_not_provisioned' from c$q$) = '', 'no r2_key plus a reason is accepted');
-- capture failed: no key, no hash, a reason
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_evidence (case_id, check_index, phase, kind, missing_reason) select case_id, 2, 'after', 'screenshot', 'capture_failed' from c$q$) = '', 'no r2_key and no hash, with a reason, is accepted');
-- neither stored nor explained
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_evidence (case_id, check_index, phase, kind, sha256) select case_id, 3, 'after', 'screenshot', repeat('d',64) from c$q$) = '23514', 'a row with no key and no reason is refused');
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_evidence (case_id, check_index, phase, kind, r2_key, sha256) select case_id, 3, 'during', 'screenshot', 'k', repeat('d',64) from c$q$) = '23514', 'an unknown phase is refused');
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_evidence (case_id, check_index, phase, kind, r2_key, sha256) select case_id, -1, 'after', 'screenshot', 'k', repeat('d',64) from c$q$) = '23514', 'a negative check_index is refused');
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_evidence (case_id, check_index, phase, kind, r2_key, sha256) select case_id, 3, 'after', 'screenshot', 'k', 'nothex' from c$q$) = '23514', 'a present hash must still be 64 hex characters');
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_evidence (case_id, check_index, phase, kind, missing_reason) select case_id, 3, 'after', 'screenshot', repeat('x', 41) from c$q$) = '23514', 'a reason is a short code');
-- a repeated capture
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_evidence (case_id, check_index, phase, kind, r2_key, sha256) select case_id, 1, 'after', 'screenshot', 'k/1', repeat('b',64) from c$q$) = '23505', 'the same capture twice is refused');
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_evidence (case_id, check_index, phase, kind, r2_key, sha256) select case_id, 1, 'after', 'screenshot', 'k/1', repeat('b',64) from c on conflict do nothing$q$) = '', 'insert-or-ignore is quiet');
select pg_temp.assert((select count(*) = 4 from public.removal_evidence where case_id = (select case_id from c)), 'four rows: legacy, stored, not provisioned, capture failed');
select pg_temp.assert((select count(*) = 1 from public.removal_evidence where r2_key is null and sha256 is null and missing_reason = 'capture_failed'), 'the failed capture is on record, not dropped');

-- ===== 5. events: one per case per check, still append only =====
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_events (case_id, check_index, from_state, to_state, recipe_version, outcome, reason_code) select case_id, 1, 'submitted', 'removed', 1, 'removed', 'page_content+search_result' from c$q$) = '', 'the first check is recorded');
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_events (case_id, check_index, from_state, to_state, outcome, reason_code) select case_id, 1, 'submitted', 'removed', 'removed', 'page_content+search_result' from c$q$) = '23505', 'the same check twice is refused');
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_events (case_id, check_index, from_state, to_state, outcome, reason_code) select case_id, 1, 'submitted', 'removed', 'removed', 'page_content+search_result' from c on conflict do nothing$q$) = '', 'insert-or-ignore is quiet');
select pg_temp.assert((select count(*) = 1 from public.removal_events where case_id = (select case_id from c) and check_index = 1), 'exactly one event for check 1');
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_events (case_id, check_index, to_state, outcome) select case_id, 2, 'recheck_due', 'unknown' from c$q$) = '', 'the next check is a new row');
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_events (case_id, check_index, to_state, outcome) select case_id, 0, 'recheck_due', 'unknown' from c$q$) = '23514', 'check_index starts at 1');
-- MPC-11667 style events (no check_index) can repeat: they are state changes, not checks
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_events (case_id, from_state, to_state) select case_id, 'queued', 'discovering' from c$q$) = '', 'a state change with no check_index');
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_events (case_id, from_state, to_state) select case_id, 'queued', 'discovering' from c$q$) = '', 'and another');
select pg_temp.assert(pg_temp.try_as('service_role', $q$update public.removal_events set outcome = 'x'$q$) = '42501', 'service_role still cannot update an event');
select pg_temp.assert(pg_temp.try_as('service_role', $q$delete from public.removal_events$q$) = '42501', 'service_role still cannot delete an event');
select pg_temp.assert(not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'removal_events' and (column_name ~* '(^|_)(user|email|mail|url|ip)(_|$)' or udt_name = 'uuid' and column_name <> 'id' and column_name <> 'case_id')), 'the log still holds no personal columns');

-- ===== 6. an anonymous or signed-in caller still sees nothing =====
select pg_temp.assert(pg_temp.try_as('anon', 'select 1 from public.removal_evidence') = '42501', 'anon cannot read evidence');
select pg_temp.assert(pg_temp.try_as('authenticated', 'select 1 from public.removal_events') = '42501', 'authenticated cannot read events');

rollback;
\echo OK mpc-11671-removal-evidence-event-keys
