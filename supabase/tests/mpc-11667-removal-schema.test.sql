-- MPC-11667: assertions for the removal engine schema (migration 20261129040000_mpc_11667_removal_engine_schema.sql). Throwaway database only.
-- supabase/tests/run.sh has already applied the migration once (post-baseline loop). SYNTHETIC identities only (example.test).
-- Every check RAISES on failure; the file rolls back.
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

-- ===== 1. applying the migration twice is clean: nothing changes, nothing errors =====
create temp table shape_before as
  select (select string_agg(table_name || '.' || column_name || ':' || data_type || ':' || is_nullable || ':' || coalesce(column_default, ''), ',' order by table_name, column_name)
            from information_schema.columns where table_schema = 'public' and table_name in ('removal_tasks','removal_evidence','removal_events','removal_authorisations')) as cols,
         (select string_agg(indexname, ',' order by indexname) from pg_indexes where schemaname = 'public' and tablename like 'removal\_%') as idx,
         (select string_agg(conname, ',' order by conname) from pg_constraint where conrelid::regclass::text like 'public.removal\_%') as cons,
         (select string_agg(tgname, ',' order by tgname) from pg_trigger where tgrelid::regclass::text like 'public.removal\_%' and not tgisinternal) as trg;
\i supabase/migrations/20261129040000_mpc_11667_removal_engine_schema.sql
\i supabase/migrations/20261129040000_mpc_11667_removal_engine_schema.sql
-- re-applying 040000 puts ITS mpt_scan_is_kept (open = state not removed / still_listed) back; the chain's last word is 20261129100000 (decision 7, is_open), so apply it again
-- and let every later purge assertion in this file run against the function that is actually the end of the chain.
\i supabase/migrations/20261129100000_mpc_11667c_removal_spine_reconcile.sql
-- and 20261201160000 (MPC-11667h, retention) is the chain's real last word on mpt_scan_is_kept: apply it too, so section 8 runs against the function production would have
\i supabase/migrations/20261201160000_mpc_11667h_removal_retention_reconcile.sql
select pg_temp.assert((select b.cols is not distinct from
    (select string_agg(table_name || '.' || column_name || ':' || data_type || ':' || is_nullable || ':' || coalesce(column_default, ''), ',' order by table_name, column_name)
       from information_schema.columns where table_schema = 'public' and table_name in ('removal_tasks','removal_evidence','removal_events','removal_authorisations'))
  from shape_before b), 'applying twice leaves every column as it was');
select pg_temp.assert((select b.idx is not distinct from (select string_agg(indexname, ',' order by indexname) from pg_indexes where schemaname = 'public' and tablename like 'removal\_%') from shape_before b), 'applying twice leaves every index as it was');
select pg_temp.assert((select b.cons is not distinct from (select string_agg(conname, ',' order by conname) from pg_constraint where conrelid::regclass::text like 'public.removal\_%') from shape_before b), 'applying twice leaves every constraint as it was');
select pg_temp.assert((select b.trg is not distinct from (select string_agg(tgname, ',' order by tgname) from pg_trigger where tgrelid::regclass::text like 'public.removal\_%' and not tgisinternal) from shape_before b), 'applying twice leaves every trigger as it was');

-- ===== 2. the old columns and constraints are all still there, unchanged =====
select pg_temp.assert((select count(*) = 6 from information_schema.columns where table_schema = 'public' and table_name = 'removal_tasks'
   and column_name in ('status','manual_confirmation','completed_at','broker_name','signal_id','user_id')), 'the MPC-6677 columns are intact');
select pg_temp.assert((select column_default = 'false' and data_type = 'boolean' and is_nullable = 'NO' from information_schema.columns where table_schema = 'public' and table_name = 'removal_tasks' and column_name = 'manual_confirmation'), 'manual_confirmation is untouched');
select pg_temp.assert((select count(*) = 3 from pg_constraint where conrelid = 'public.removal_tasks'::regclass and conname in ('removal_tasks_status_check','removal_tasks_broker_name_check','removal_tasks_pkey')), 'the existing constraints are intact');
select pg_temp.assert((select pg_get_constraintdef(oid) like '%not_started%in_progress%completed%failed%' from pg_constraint where conname = 'removal_tasks_status_check'), 'the status check still lists its four values');

-- ===== 3. fixtures: one user, scans overdue for the purge =====
insert into public.users (id, email) values ('11667000-0000-0000-0000-000000000001', 'removal.test+11667@example.test');
-- three scans delivered 9 days ago (free record, 7-day deadline: overdue). O has an open case, C a closed one, N none.
insert into public.scans (id, user_id, email_scanned, source, report_sent_at, delivery_status, delivery_status_at) values
  ('11667000-0000-0000-0000-0000000000a1', '11667000-0000-0000-0000-000000000001', 'open.test+11667@example.test',   'web_scan', now() - interval '9 days', 'delivered', now() - interval '9 days'),
  ('11667000-0000-0000-0000-0000000000a2', '11667000-0000-0000-0000-000000000001', 'closed.test+11667@example.test', 'web_scan', now() - interval '9 days', 'delivered', now() - interval '9 days'),
  ('11667000-0000-0000-0000-0000000000a3', '11667000-0000-0000-0000-000000000001', 'none.test+11667@example.test',   'web_scan', now() - interval '9 days', 'delivered', now() - interval '9 days'),
  -- MPC-11667h: a fresh scan that is NOT due keeps this person's user row alive through the purge (the purge deletes a free user whose last scan goes, and the user's cases with them: see the 20261201160000 header)
  ('11667000-0000-0000-0000-0000000000f1', '11667000-0000-0000-0000-000000000001', 'fresh.test+11667@example.test',  'web_scan', now(), 'delivered', now());
insert into public.signals (id, scan_id, category, signal_type, severity, data_source) values
  ('11667000-0000-0000-0000-0000000000b1', '11667000-0000-0000-0000-0000000000a1', 'broker', 'synthetic', 'low', 'synthetic'),
  ('11667000-0000-0000-0000-0000000000b2', '11667000-0000-0000-0000-0000000000a2', 'broker', 'synthetic', 'low', 'synthetic');
select pg_temp.assert((select count(*) = 3 and bool_and(delete_after <= now()) from public.scans where id::text like '11667000-%' and id <> '11667000-0000-0000-0000-0000000000f1'), 'all three scans are past their deletion deadline');

-- ===== 4. every state is accepted (one UPDATE each, so each value passes the CHECK); an unknown one is refused =====
insert into public.removal_tasks (id, user_id, signal_id, broker_name) values
  ('11667000-0000-0000-0000-0000000000c1', '11667000-0000-0000-0000-000000000001', '11667000-0000-0000-0000-0000000000b1', 'Spokeo'),
  ('11667000-0000-0000-0000-0000000000c2', '11667000-0000-0000-0000-000000000001', '11667000-0000-0000-0000-0000000000b2', 'Spokeo');
select pg_temp.assert((select state = 'queued' and attempts = 0 and case_id is not null and next_check_at is null and listing_url is null and recipe_id is null and recipe_version is null and last_error is null
                         from public.removal_tasks where id = '11667000-0000-0000-0000-0000000000c1'), 'a new row starts queued with attempts 0 and a case_id');
select pg_temp.assert((select count(distinct case_id) = 2 from public.removal_tasks where id::text like '11667000-%'), 'every case has its own case_id');
select pg_temp.assert(pg_temp.try_as('service_role', format($q$update public.removal_tasks set state = %L where id = '11667000-0000-0000-0000-0000000000c1'$q$, 'queued')) = '', 'queued accepted');
select pg_temp.assert(pg_temp.try_as('service_role', format($q$update public.removal_tasks set state = %L where id = '11667000-0000-0000-0000-0000000000c1'$q$, 'discovering')) = '', 'discovering accepted');
select pg_temp.assert(pg_temp.try_as('service_role', format($q$update public.removal_tasks set state = %L where id = '11667000-0000-0000-0000-0000000000c1'$q$, 'found')) = '', 'found accepted');
select pg_temp.assert(pg_temp.try_as('service_role', format($q$update public.removal_tasks set state = %L where id = '11667000-0000-0000-0000-0000000000c1'$q$, 'submitting')) = '', 'submitting accepted');
select pg_temp.assert(pg_temp.try_as('service_role', format($q$update public.removal_tasks set state = %L where id = '11667000-0000-0000-0000-0000000000c1'$q$, 'awaiting_email')) = '', 'awaiting_email accepted');
select pg_temp.assert(pg_temp.try_as('service_role', format($q$update public.removal_tasks set state = %L where id = '11667000-0000-0000-0000-0000000000c1'$q$, 'submitted')) = '', 'submitted accepted');
select pg_temp.assert(pg_temp.try_as('service_role', format($q$update public.removal_tasks set state = %L where id = '11667000-0000-0000-0000-0000000000c1'$q$, 'recheck_due')) = '', 'recheck_due accepted');
select pg_temp.assert(pg_temp.try_as('service_role', format($q$update public.removal_tasks set state = %L where id = '11667000-0000-0000-0000-0000000000c1'$q$, 'removed')) = '', 'removed accepted');
select pg_temp.assert(pg_temp.try_as('service_role', format($q$update public.removal_tasks set state = %L where id = '11667000-0000-0000-0000-0000000000c1'$q$, 'still_listed')) = '', 'still_listed accepted');
select pg_temp.assert(pg_temp.try_as('service_role', format($q$update public.removal_tasks set state = %L where id = '11667000-0000-0000-0000-0000000000c1'$q$, 'blocked')) = '', 'blocked accepted');
select pg_temp.assert(pg_temp.try_as('service_role', format($q$update public.removal_tasks set state = %L where id = '11667000-0000-0000-0000-0000000000c1'$q$, 'human_required')) = '', 'human_required accepted');
select pg_temp.assert(pg_temp.try_as('service_role', $q$update public.removal_tasks set state = 'done' where id = '11667000-0000-0000-0000-0000000000c1'$q$) = '23514', 'an unknown state is refused');
select pg_temp.assert(pg_temp.try_as('service_role', $q$update public.removal_tasks set state = 'QUEUED' where id = '11667000-0000-0000-0000-0000000000c1'$q$) = '23514', 'state is case-sensitive');
select pg_temp.assert(pg_temp.try_as('service_role', $q$update public.removal_tasks set state = null where id = '11667000-0000-0000-0000-0000000000c1'$q$) = '23502', 'state cannot be NULL');
select pg_temp.assert(pg_temp.try_as('service_role', $q$update public.removal_tasks set attempts = -1 where id = '11667000-0000-0000-0000-0000000000c1'$q$) = '23514', 'attempts cannot be negative');
select pg_temp.assert(pg_temp.try_as('service_role', $q$update public.removal_tasks set recipe_version = 0 where id = '11667000-0000-0000-0000-0000000000c1'$q$) = '23514', 'recipe_version starts at 1');
-- the old status column still works on its own
select pg_temp.assert(pg_temp.try_as('service_role', $q$update public.removal_tasks set status = 'in_progress', manual_confirmation = true where id = '11667000-0000-0000-0000-0000000000c1'$q$) = '', 'the manual status flow still works');
select pg_temp.assert((select state = 'human_required' and manual_confirmation from public.removal_tasks where id = '11667000-0000-0000-0000-0000000000c1'), 'and does not move state');

-- ===== 5. RLS is enabled and forced on the three new tables; service_role only =====
select pg_temp.assert((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.removal_evidence'::regclass),       'removal_evidence: RLS enabled and forced');
select pg_temp.assert((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.removal_events'::regclass),         'removal_events: RLS enabled and forced');
select pg_temp.assert((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.removal_authorisations'::regclass), 'removal_authorisations: RLS enabled and forced');
select pg_temp.assert((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.removal_tasks'::regclass),          'removal_tasks: RLS still enabled and forced');
select pg_temp.assert(not exists (select 1 from pg_policies where schemaname = 'public' and tablename in ('removal_evidence','removal_events','removal_authorisations')), 'no policy opens any of them');
do $$
declare t text;
begin
  foreach t in array array['removal_evidence','removal_events','removal_authorisations'] loop
    perform pg_temp.assert(pg_temp.try_as('anon', format('select 1 from public.%I', t)) = '42501', t || ': anon denied');
    perform pg_temp.assert(pg_temp.try_as('authenticated', format('select 1 from public.%I', t)) = '42501', t || ': authenticated denied');
    perform pg_temp.assert(pg_temp.try_as('anon', format('insert into public.%I default values', t)) = '42501', t || ': anon cannot write');
    perform pg_temp.assert(pg_temp.try_as('authenticated', format('insert into public.%I default values', t)) = '42501', t || ': authenticated cannot write');
    perform pg_temp.assert(pg_temp.try_as('service_role', format('select 1 from public.%I', t)) = '', t || ': service_role reads');
    perform pg_temp.assert(not exists (select 1 from information_schema.role_table_grants where table_schema = 'public' and table_name = t and grantee in ('PUBLIC','anon','authenticated')), t || ': no grant to PUBLIC, anon or authenticated');
    perform pg_temp.assert((select count(*) = 2 from information_schema.columns where table_schema = 'public' and table_name = t and column_name in ('id','created_at')), t || ': has id and created_at');
  end loop;
  perform pg_temp.assert((select count(*) = 2 from information_schema.columns where table_schema = 'public' and column_name = 'updated_at' and table_name in ('removal_evidence','removal_authorisations')), 'evidence and authorisations have updated_at');
  perform pg_temp.assert(not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'removal_events' and column_name = 'updated_at'), 'the append-only log has no updated_at');
end $$;

-- ===== 6. evidence and authorisations: shape checks, keys, cascade =====
insert into public.removal_evidence (case_id, kind, r2_key, sha256, http_status)
  select case_id, 'screenshot', 'evidence/11667/test.png', repeat('a', 64), 200 from public.removal_tasks where id = '11667000-0000-0000-0000-0000000000c1';
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_evidence (case_id, kind, r2_key, sha256) values (gen_random_uuid(), 'screenshot', 'k', repeat('a',64))$q$) = '23503', 'evidence needs a real case');
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_evidence (case_id, kind, r2_key, sha256) select case_id, 'screenshot', 'k', 'nothex' from public.removal_tasks where id = '11667000-0000-0000-0000-0000000000c1'$q$) = '23514', 'a non-hex hash is refused');
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_evidence (case_id, kind, r2_key, sha256, http_status) select case_id, 'screenshot', 'k', repeat('a',64), 99 from public.removal_tasks where id = '11667000-0000-0000-0000-0000000000c1'$q$) = '23514', 'a bad HTTP status is refused');
insert into public.removal_authorisations (user_id, case_id, jurisdiction, scope, document_sha256, signed_at)
  select '11667000-0000-0000-0000-000000000001', case_id, 'HK', 'opt-out at Spokeo', repeat('b', 64), now() from public.removal_tasks where id = '11667000-0000-0000-0000-0000000000c1';
insert into public.removal_authorisations (user_id, case_id, jurisdiction, scope, document_sha256, signed_at)
  values ('11667000-0000-0000-0000-000000000001', null, 'HK', 'every broker in the pilot', repeat('c', 64), now());
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_authorisations (user_id, jurisdiction, scope, document_sha256, signed_at) values ('11667000-0000-0000-0000-000000000001', 'HK', 's', 'nothex', now())$q$) = '23514', 'a non-hex document hash is refused');
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_authorisations (user_id, jurisdiction, scope, document_sha256, signed_at) values (gen_random_uuid(), 'HK', 's', repeat('c',64), now())$q$) = '23503', 'an authorisation needs a real person');
select pg_temp.assert(pg_temp.try_as('service_role', $q$update public.removal_evidence set kind = 'page_copy'$q$) = '', 'evidence can be corrected');
update public.removal_evidence set created_at = now() - interval '1 day';
update public.removal_evidence set kind = 'screenshot';
select pg_temp.assert((select updated_at > created_at from public.removal_evidence limit 1), 'updated_at moves on update');

-- ===== 7. removal_events is append only =====
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_events (case_id, from_state, to_state, recipe_version, duration_ms, outcome, reason_code) values (gen_random_uuid(), null, 'queued', 1, 12, 'unknown', 'created')$q$) = '', 'service_role appends an event');
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_events (case_id, from_state, to_state) values (gen_random_uuid(), 'queued', 'discovering')$q$) = '', 'a second event');
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_events (case_id, to_state) values (gen_random_uuid(), 'gone')$q$) = '23514', 'an unknown to_state is refused');
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_events (case_id, from_state, to_state) values (gen_random_uuid(), 'gone', 'queued')$q$) = '23514', 'an unknown from_state is refused');
select pg_temp.assert(pg_temp.try_as('service_role', $q$update public.removal_events set outcome = 'x'$q$) = '42501', 'service_role cannot update an event');
select pg_temp.assert(pg_temp.try_as('service_role', $q$delete from public.removal_events$q$) = '42501', 'service_role cannot delete an event');
select pg_temp.assert(pg_temp.try_as('service_role', $q$truncate public.removal_events$q$) = '42501', 'service_role cannot truncate the log');
do $$ begin
  begin update public.removal_events set outcome = 'x'; raise exception 'ASSERTION FAILED: the table owner updated an event'; exception when insufficient_privilege then null; end;
  begin delete from public.removal_events; raise exception 'ASSERTION FAILED: the table owner deleted an event'; exception when insufficient_privilege then null; end;
  begin truncate public.removal_events; raise exception 'ASSERTION FAILED: the table owner truncated the log'; exception when insufficient_privilege then null; end;
end $$;
select pg_temp.assert((select count(*) = 2 from public.removal_events), 'both events are still there');
select pg_temp.assert(not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'removal_events' and (column_name ~* '(^|_)(user|email|mail|url|ip)(_|$)' or udt_name = 'inet')), 'the log holds no person, address or URL');

-- ===== 8. an open case survives the purge; a closed one does not block it =====
-- scan A1 has an open case (c1) that is still before submission and authorised (section 6), A2 a closed one (c2), A3 none.
-- decision 7 (MPC-11667c): closure is is_open = false with a reason, not a state name. c2 is closed as cancelled.
-- MPC-11667h: c1 is put back to 'queued' (before submission) so that the hold applies; the later states are tested below.
update public.removal_tasks set state = 'queued' where id = '11667000-0000-0000-0000-0000000000c1';
update public.removal_tasks set state = 'removed', is_open = false, closed_at = now(), closed_reason = 'cancelled' where id = '11667000-0000-0000-0000-0000000000c2';
select pg_temp.assert((select public.mpt_scan_is_kept(s) from public.scans s where s.id = '11667000-0000-0000-0000-0000000000a1'), 'open case: the scan counts as kept');
select pg_temp.assert(not (select public.mpt_scan_is_kept(s) from public.scans s where s.id = '11667000-0000-0000-0000-0000000000a2'), 'closed case: the scan is not kept');
select pg_temp.assert(not (select public.mpt_scan_is_kept(s) from public.scans s where s.id = '11667000-0000-0000-0000-0000000000a3'), 'no case: the scan is not kept');
do $$
declare r jsonb;
begin
  r := public.mpt_purge_expired_scans(false);
  perform pg_temp.assert(exists (select 1 from public.scans where id = '11667000-0000-0000-0000-0000000000a1'), 'the scan with the open case survived the purge');
  perform pg_temp.assert(exists (select 1 from public.removal_tasks where id = '11667000-0000-0000-0000-0000000000c1'), 'and so did its case');
  perform pg_temp.assert(exists (select 1 from public.removal_evidence e join public.removal_tasks t using (case_id) where t.id = '11667000-0000-0000-0000-0000000000c1'), 'and its evidence');
  perform pg_temp.assert(not exists (select 1 from public.scans where id = '11667000-0000-0000-0000-0000000000a2'), 'the scan with the closed case was purged');
  perform pg_temp.assert(not exists (select 1 from public.scans where id = '11667000-0000-0000-0000-0000000000a3'), 'the scan with no case was purged');
  perform pg_temp.assert(exists (select 1 from public.removal_tasks where id = '11667000-0000-0000-0000-0000000000c2' and signal_id is null), 'the closed case SURVIVED the purge of its scan, unlinked (MPC-11667h: signal_id is ON DELETE SET NULL)');
  perform pg_temp.assert((r->>'scans')::int = 2, 'exactly two scans were purged: ' || r::text);
end $$;
-- MPC-11667h: an open, authorised case holds the scan only BEFORE submission; from `submitted` on the scan is released (the case keeps the re-check identifiers); closing releases it too
do $$
declare st text;
begin
  foreach st in array array['queued','discovering','found','submitting','awaiting_email'] loop
    update public.removal_tasks set state = st where id = '11667000-0000-0000-0000-0000000000c1';
    perform pg_temp.assert((select public.mpt_scan_is_kept(s) from public.scans s where s.id = '11667000-0000-0000-0000-0000000000a1'), st || ' with is_open and an authorisation: the scan is held');
  end loop;
  foreach st in array array['submitted','recheck_due','removed','still_listed','blocked','human_required'] loop
    update public.removal_tasks set state = st where id = '11667000-0000-0000-0000-0000000000c1';
    perform pg_temp.assert(not (select public.mpt_scan_is_kept(s) from public.scans s where s.id = '11667000-0000-0000-0000-0000000000a1'), st || ': after submission the scan is released');
  end loop;
  update public.removal_tasks set state = 'queued', is_open = false, closed_at = now(), closed_reason = 'superseded' where id = '11667000-0000-0000-0000-0000000000c1';
  perform pg_temp.assert(not (select public.mpt_scan_is_kept(s) from public.scans s where s.id = '11667000-0000-0000-0000-0000000000a1'), 'a closed case releases the scan');
  update public.removal_tasks set is_open = true, closed_at = null, closed_reason = null where id = '11667000-0000-0000-0000-0000000000c1';
end $$;
-- the older reasons to keep a scan are unchanged
update public.scans set kept_at = now() where id = '11667000-0000-0000-0000-0000000000a1';
select pg_temp.assert((select public.mpt_scan_is_kept(s) from public.scans s where s.id = '11667000-0000-0000-0000-0000000000a1'), 'kept_at still keeps a scan');
-- MPC-11667h: once the case is past submission and the scan is purged, the case, its evidence and the anonymous log all stay (unlinked from the scan)
update public.scans set kept_at = null where id = '11667000-0000-0000-0000-0000000000a1';
update public.removal_tasks set state = 'submitted' where id = '11667000-0000-0000-0000-0000000000c1';
do $$ begin perform public.mpt_purge_expired_scans(false); end $$;
select pg_temp.assert(not exists (select 1 from public.scans where id = '11667000-0000-0000-0000-0000000000a1'), 'the scan of a submitted case was purged');
select pg_temp.assert(exists (select 1 from public.removal_tasks where id = '11667000-0000-0000-0000-0000000000c1' and signal_id is null), 'the submitted case survived, unlinked');
select pg_temp.assert(exists (select 1 from public.removal_evidence where r2_key = 'evidence/11667/test.png'), 'and so did its evidence rows');
select pg_temp.assert((select count(*) = 2 from public.removal_events), 'and leaves the append-only log alone');

-- ===== 9. backfill of rows written by the manual flow (MPC-6677), proved by taking the new columns away and applying the migration again =====
savepoint legacy;
-- MPC-11671: the standalone trigger reads columns this section drops to rebuild a legacy table; on live it was created after them. Drop it here (rolled back with the savepoint).
drop trigger if exists removal_tasks_standalone on public.removal_tasks;
drop table public.removal_evidence, public.removal_events, public.removal_authorisations;
alter table public.removal_tasks drop column case_id, drop column listing_url, drop column recipe_id, drop column recipe_version, drop column state,
  drop column next_check_at, drop column attempts, drop column last_error;
insert into public.users (id, email) values ('11667000-0000-0000-0000-000000000002', 'legacy.test+11667@example.test');
insert into public.scans (id, user_id, email_scanned) values ('11667000-0000-0000-0000-0000000000d1', '11667000-0000-0000-0000-000000000002', 'legacy.test+11667@example.test');
insert into public.signals (id, scan_id, category, signal_type, severity, data_source) select ('11667000-0000-0000-0000-0000000000e' || i)::uuid, '11667000-0000-0000-0000-0000000000d1', 'broker', 'synthetic', 'low', 'synthetic' from generate_series(1, 4) i;
insert into public.removal_tasks (id, user_id, signal_id, broker_name, status, manual_confirmation, completed_at, created_at, updated_at) values
  ('11667000-0000-0000-0000-0000000000f1', '11667000-0000-0000-0000-000000000002', '11667000-0000-0000-0000-0000000000e1', 'A', 'not_started', false, null,                       '2026-01-01 00:00+00', '2026-01-02 00:00+00'),
  ('11667000-0000-0000-0000-0000000000f2', '11667000-0000-0000-0000-000000000002', '11667000-0000-0000-0000-0000000000e2', 'B', 'in_progress', false, null,                       '2026-01-01 00:00+00', '2026-01-02 00:00+00'),
  ('11667000-0000-0000-0000-0000000000f3', '11667000-0000-0000-0000-000000000002', '11667000-0000-0000-0000-0000000000e3', 'C', 'completed',   true,  '2026-01-03 00:00+00', '2026-01-01 00:00+00', '2026-01-03 00:00+00'),
  ('11667000-0000-0000-0000-0000000000f4', '11667000-0000-0000-0000-000000000002', '11667000-0000-0000-0000-0000000000e4', 'D', 'failed',      false, null,                       '2026-01-01 00:00+00', '2026-01-02 00:00+00');
\i supabase/migrations/20261129040000_mpc_11667_removal_engine_schema.sql
select pg_temp.assert((select string_agg(broker_name || '=' || state, ',' order by broker_name) = 'A=queued,B=human_required,C=removed,D=blocked' from public.removal_tasks where id::text like '11667000-%f_'), 'legacy rows backfilled: not_started->queued, in_progress->human_required, completed->removed, failed->blocked');
select pg_temp.assert((select string_agg(broker_name || '=' || status, ',' order by broker_name) = 'A=not_started,B=in_progress,C=completed,D=failed' from public.removal_tasks where id::text like '11667000-%f_'), 'the old status column is unchanged');
select pg_temp.assert((select manual_confirmation from public.removal_tasks where broker_name = 'C' and user_id = '11667000-0000-0000-0000-000000000002') and (select count(*) = 1 from public.removal_tasks where manual_confirmation and user_id = '11667000-0000-0000-0000-000000000002'), 'manual_confirmation is unchanged');
select pg_temp.assert((select count(*) = 4 and bool_and(updated_at < '2026-02-01') and count(distinct case_id) = 4 from public.removal_tasks where user_id = '11667000-0000-0000-0000-000000000002'), 'legacy rows keep their updated_at and each gets its own case_id');
-- a second apply must not re-run the backfill over what the engine has done since
update public.removal_tasks set state = 'discovering' where broker_name = 'B' and user_id = '11667000-0000-0000-0000-000000000002';
\i supabase/migrations/20261129040000_mpc_11667_removal_engine_schema.sql
select pg_temp.assert((select state = 'discovering' from public.removal_tasks where broker_name = 'B' and user_id = '11667000-0000-0000-0000-000000000002'), 're-applying does not undo the engine');
rollback to savepoint legacy;

-- ===== 10. MPC-11667b: service_role holds only SELECT and INSERT on the log, even where the default ACL hands out everything =====
-- The first migration's "grant select, insert" cannot take privileges away. Live's default ACL gave service_role all of them, and the trigger error code (42501)
-- in section 7 hid that. So: put the live situation back, apply the fix migration, and read the privileges themselves.
grant all on table public.removal_events to service_role;
select pg_temp.assert(has_table_privilege('service_role', 'public.removal_events', 'UPDATE') and has_table_privilege('service_role', 'public.removal_events', 'TRIGGER'), 'fixture: service_role has the wide default privileges, as on live');
\i supabase/migrations/20261129061000_mpc_11667b_removal_events_grants.sql
\i supabase/migrations/20261129061000_mpc_11667b_removal_events_grants.sql
select pg_temp.assert(has_table_privilege('service_role', 'public.removal_events', 'SELECT') and has_table_privilege('service_role', 'public.removal_events', 'INSERT'), 'service_role can read and append');
select pg_temp.assert(not has_table_privilege('service_role', 'public.removal_events', 'UPDATE'),     'service_role holds no UPDATE on the log');
select pg_temp.assert(not has_table_privilege('service_role', 'public.removal_events', 'DELETE'),     'service_role holds no DELETE on the log');
select pg_temp.assert(not has_table_privilege('service_role', 'public.removal_events', 'TRUNCATE'),   'service_role holds no TRUNCATE on the log');
select pg_temp.assert(not has_table_privilege('service_role', 'public.removal_events', 'TRIGGER'),    'service_role cannot drop or disable the append-only triggers');
select pg_temp.assert(not has_table_privilege('service_role', 'public.removal_events', 'REFERENCES'), 'service_role holds no REFERENCES on the log');
select pg_temp.assert(not has_table_privilege('anon', 'public.removal_events', 'SELECT') and not has_table_privilege('authenticated', 'public.removal_events', 'SELECT'), 'anon and authenticated still hold nothing');
select pg_temp.assert(pg_temp.try_as('service_role', $q$update public.removal_events set outcome = 'x'$q$) = '42501', 'and an update is refused');
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_events (case_id, to_state) values (gen_random_uuid(), 'queued')$q$) = '', 'and an append still works');

rollback;
select 'mpc-11667 removal schema: all assertions passed';
