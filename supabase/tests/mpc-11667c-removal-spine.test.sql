-- MPC-11667c: assertions for migration 20261129100000_mpc_11667c_removal_spine_reconcile.sql. Throwaway database only. SYNTHETIC identities only (example.test).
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

-- ===== 1. applying it again is clean, and the state CHECK is still the eleven states =====
create temp table shape_before as
  select (select string_agg(table_name || '.' || column_name || ':' || data_type || ':' || is_nullable || ':' || coalesce(column_default, '') || ':' || coalesce(generation_expression, ''), ',' order by table_name, column_name)
            from information_schema.columns where table_schema = 'public' and table_name in ('removal_tasks','removal_evidence','removal_events','removal_authorisations')) as cols,
         (select string_agg(indexname, ',' order by indexname) from pg_indexes where schemaname = 'public' and tablename like 'removal\_%') as idx,
         (select string_agg(conname, ',' order by conname) from pg_constraint where conrelid::regclass::text like 'public.removal\_%') as cons,
         (select string_agg(tgname, ',' order by tgname) from pg_trigger where tgrelid::regclass::text like 'public.removal\_%' and not tgisinternal) as trg,
         (select prosrc from pg_proc where oid = 'public.mpt_scan_is_kept(public.scans)'::regprocedure) as fn;
\i supabase/migrations/20261129100000_mpc_11667c_removal_spine_reconcile.sql
\i supabase/migrations/20261129100000_mpc_11667c_removal_spine_reconcile.sql
-- 20261129100000 puts its own mpt_scan_is_kept back; 20261201160000 (MPC-11667h) is the chain's last word on it, so apply that too before comparing
\i supabase/migrations/20261201160000_mpc_11667h_removal_retention_reconcile.sql
select pg_temp.assert((select b.cols is not distinct from
    (select string_agg(table_name || '.' || column_name || ':' || data_type || ':' || is_nullable || ':' || coalesce(column_default, '') || ':' || coalesce(generation_expression, ''), ',' order by table_name, column_name)
       from information_schema.columns where table_schema = 'public' and table_name in ('removal_tasks','removal_evidence','removal_events','removal_authorisations'))
  from shape_before b), 'applying twice leaves every column as it was');
select pg_temp.assert((select b.idx is not distinct from (select string_agg(indexname, ',' order by indexname) from pg_indexes where schemaname = 'public' and tablename like 'removal\_%') from shape_before b), 'applying twice leaves every index as it was');
select pg_temp.assert((select b.cons is not distinct from (select string_agg(conname, ',' order by conname) from pg_constraint where conrelid::regclass::text like 'public.removal\_%') from shape_before b), 'applying twice leaves every constraint as it was');
select pg_temp.assert((select b.trg is not distinct from (select string_agg(tgname, ',' order by tgname) from pg_trigger where tgrelid::regclass::text like 'public.removal\_%' and not tgisinternal) from shape_before b), 'applying twice leaves every trigger as it was');
select pg_temp.assert((select b.fn is not distinct from (select prosrc from pg_proc where oid = 'public.mpt_scan_is_kept(public.scans)'::regprocedure) from shape_before b), 'applying twice leaves mpt_scan_is_kept as it was');
select pg_temp.assert(pg_get_constraintdef((select oid from pg_constraint where conname = 'removal_tasks_state_check')) !~ 'unknown', 'unknown is an outcome, not a case state: removal_tasks.state is still the eleven');
select pg_temp.assert((select count(*) = 11 from (select unnest(regexp_split_to_array(substring(pg_get_constraintdef((select oid from pg_constraint where conname = 'removal_tasks_state_check')) from 'ARRAY\[(.*)\]'), ', ')) ) x), 'the case state list has exactly eleven entries');

-- ===== 2. fixture: one case =====
insert into public.users (id, email) values ('1166c000-0000-0000-0000-000000000001', 'spine.test+11667c@example.test');
insert into public.scans (id, user_id, email_scanned, source, report_sent_at, delivery_status, delivery_status_at) values
  ('1166c000-0000-0000-0000-0000000000a1', '1166c000-0000-0000-0000-000000000001', 'case.test+11667c@example.test', 'web_scan', now(), 'delivered', now()),
  -- MPC-11667h: a second, never-due scan keeps this user row alive when a1 is purged (the purge deletes a free user whose last scan goes, and the user's cases with them)
  ('1166c000-0000-0000-0000-0000000000f2', '1166c000-0000-0000-0000-000000000001', 'keep.test+11667c@example.test', 'web_scan', now(), 'delivered', now());
insert into public.signals (id, scan_id, category, signal_type, severity, data_source) values
  ('1166c000-0000-0000-0000-0000000000b1', '1166c000-0000-0000-0000-0000000000a1', 'broker', 'synthetic', 'low', 'synthetic');
insert into public.removal_tasks (id, user_id, signal_id, broker_name) values
  ('1166c000-0000-0000-0000-0000000000c1', '1166c000-0000-0000-0000-000000000001', '1166c000-0000-0000-0000-0000000000b1', 'Spokeo');
insert into public.removal_authorisations (id, user_id, case_id, jurisdiction, scope, document_sha256, signed_at) values
  ('1166c000-0000-0000-0000-0000000000f1', '1166c000-0000-0000-0000-000000000001', (select case_id from public.removal_tasks where id = '1166c000-0000-0000-0000-0000000000c1'), 'HK', 'opt-out at Spokeo', repeat('a', 64), now());
create temp table c as select case_id from public.removal_tasks where id = '1166c000-0000-0000-0000-0000000000c1';
grant select on c to service_role;

-- ===== 3. check outcomes: listed | removed | unknown, and nothing else =====
select pg_temp.assert((select count(*) = 2 from pg_constraint where conrelid = 'public.removal_events'::regclass and conname in ('removal_events_outcome_check', 'removal_events_outcome_vocabulary_check')), '040000''s length check is still there AND the vocabulary check was added next to it');
select pg_temp.assert((select pg_get_constraintdef(oid) ~ 'listed.*removed.*unknown' from pg_constraint where conname = 'removal_events_outcome_vocabulary_check'), 'the vocabulary check lists listed, removed, unknown');
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_events (case_id, check_index, from_state, to_state, outcome) select case_id, 1, 'submitted', 'still_listed', 'listed' from c$q$) = '', 'listed is accepted');
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_events (case_id, check_index, from_state, to_state, outcome) select case_id, 2, 'still_listed', 'recheck_due', 'unknown' from c$q$) = '', 'unknown is accepted: a re-checkable outcome, not an error');
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_events (case_id, to_state, outcome) select case_id, 'queued', null from c$q$) = '', 'a state change that is not a check carries no outcome');
select pg_temp.assert(pg_temp.try_as('service_role', format($q$insert into public.removal_events (case_id, check_index, from_state, to_state, outcome) select case_id, 3, 'recheck_due', 'recheck_due', %L from c$q$, 'ok')) = '23514', 'ok is refused');
select pg_temp.assert(pg_temp.try_as('service_role', format($q$insert into public.removal_events (case_id, check_index, from_state, to_state, outcome) select case_id, 3, 'recheck_due', 'recheck_due', %L from c$q$, 'no_response')) = '23514', 'no_response is refused: dropped in favour of unknown');
select pg_temp.assert(pg_temp.try_as('service_role', format($q$insert into public.removal_events (case_id, check_index, from_state, to_state, outcome) select case_id, 3, 'recheck_due', 'still_listed', %L from c$q$, 'still_live')) = '23514', 'still_live is refused');
select pg_temp.assert(pg_temp.try_as('service_role', format($q$insert into public.removal_events (case_id, check_index, from_state, to_state, outcome) select case_id, 3, 'recheck_due', 'recheck_due', %L from c$q$, 'Unknown')) = '23514', 'wrong case is refused');
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_events (case_id, check_index, from_state, to_state) select case_id, 3, 'recheck_due', 'recheck_due' from c$q$) = '23514', 'a re-check event with no outcome is refused');
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_tasks (user_id, signal_id, broker_name, state) values ('1166c000-0000-0000-0000-000000000001', '1166c000-0000-0000-0000-0000000000b1', 'X', 'unknown')$q$) = '23514', 'unknown is not a case state');

-- ===== 4. removed needs two independent signals; only that is billable =====
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_events (case_id, check_index, from_state, to_state, outcome, reason_code) select case_id, 4, 'recheck_due', 'removed', 'removed', 'page_content' from c$q$) = '23514', 'one signal cannot make removed');
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_events (case_id, check_index, from_state, to_state, outcome, reason_code) select case_id, 4, 'recheck_due', 'removed', 'removed', 'search_result' from c$q$) = '23514', 'the other single signal cannot either');
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_events (case_id, check_index, from_state, to_state, outcome) select case_id, 4, 'recheck_due', 'removed', 'removed' from c$q$) = '23514', 'no signals cannot make removed');
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_events (case_id, check_index, from_state, to_state, outcome, reason_code) select case_id, 4, 'recheck_due', 'removed', 'unknown', 'page_content+search_result' from c$q$) = '23514', 'an unknown outcome cannot move a case to removed');
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_events (case_id, check_index, from_state, to_state, outcome, reason_code) select case_id, 4, 'recheck_due', 'removed', 'listed', 'page_content+search_result' from c$q$) = '23514', 'a listed outcome cannot move a case to removed');
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_events (case_id, check_index, from_state, to_state, outcome, reason_code) select case_id, 4, 'recheck_due', 'removed', 'removed', 'page_content+page_content' from c$q$) = '23514', 'one signal twice is still one signal');
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_events (case_id, check_index, from_state, to_state, outcome, reason_code) select case_id, 4, 'recheck_due', 'removed', 'removed', 'page_content+search_result' from c$q$) = '', 'two signals make removed');
select pg_temp.assert((select billable from public.removal_events where check_index = 4), 'and that event is billable');
select pg_temp.assert((select bool_and(not billable) from public.removal_events where check_index in (1, 2) or check_index is null), 'listed, unknown and non-check events are never billable');
select pg_temp.assert((select count(*) = 1 from public.removal_events where billable), 'exactly one billable event');
select pg_temp.assert(pg_temp.try_as('service_role', $q$update public.removal_events set outcome = 'removed'$q$) = '42501', 'still append only');

-- ===== 5. a receipt can be rebuilt from events + evidence rows: evidence reference, recipe, source URL =====
insert into public.removal_evidence (id, case_id, check_index, phase, kind, sha256, http_status, missing_reason, source_url)
  select '1166c000-0000-0000-0000-0000000000e1', case_id, 4, 'after', 'html', repeat('a', 64), 404, 'r2_not_provisioned', 'https://www.spokeo.test/Jane-Testperson/Springfield-IL' from c;
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_evidence (case_id, check_index, phase, kind, missing_reason, source_url) select case_id, 5, 'after', 'html', 'capture_failed', 'ftp://not-a-page' from c$q$) = '23514', 'a source URL must be http(s)');
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_events (case_id, check_index, from_state, to_state, outcome, recipe_id) select case_id, 5, 'removed', 'recheck_due', 'unknown', 'Spokeo' from c$q$) = '23514', 'a recipe id is a lowercase code');
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_events (case_id, check_index, from_state, to_state, outcome, recipe_id, evidence_ids) select case_id, 5, 'removed', 'recheck_due', 'unknown', 'spokeo', array(select gen_random_uuid() from generate_series(1, 21)) from c$q$) = '23514', 'more than 20 evidence references are refused');
select pg_temp.assert((select evidence_ids = '{}' from public.removal_events where check_index = 1), 'an event with no evidence says so: an empty list, never NULL');
-- the event the evidence belongs to is written AFTER the evidence, and names it
select pg_temp.assert(pg_temp.try_as('service_role', $q$insert into public.removal_events (case_id, check_index, from_state, to_state, outcome, reason_code, recipe_id, recipe_version, evidence_ids)
  select case_id, 6, 'recheck_due', 'removed', 'removed', 'page_content+search_result', 'spokeo', 1, array['1166c000-0000-0000-0000-0000000000e1'::uuid] from c$q$) = '', 'an event can name its evidence');
-- rebuild: events + evidence only, no join to removal_tasks
select pg_temp.assert((select count(*) = 1 and bool_and(v.sha256 = repeat('a', 64) and v.source_url like 'https://www.spokeo.test/%' and v.http_status = 404 and v.missing_reason = 'r2_not_provisioned')
  from public.removal_events e join public.removal_evidence v on v.id = any (e.evidence_ids) and v.case_id = e.case_id
  where e.check_index = 6 and e.recipe_id = 'spokeo' and e.recipe_version = 1 and e.billable), 'the check, its recipe, its evidence hash, status and page URL come back from the two tables alone');
select pg_temp.assert(not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'removal_events' and (column_name ~* '(^|_)(user|email|mail|url|ip)(_|$)' or udt_name = 'inet')), 'the log still holds no person, address or URL');

-- ===== 6. case lifecycle (decision 7): is_open / closed_at / closed_reason, and the purge guard keyed on is_open =====
select pg_temp.assert((select count(*) = 3 from information_schema.columns where table_schema = 'public' and table_name = 'removal_tasks' and column_name in ('is_open','closed_at','closed_reason')), 'the three lifecycle columns exist');
select pg_temp.assert((select is_open and closed_at is null and closed_reason is null from public.removal_tasks where id = '1166c000-0000-0000-0000-0000000000c1'), 'a case starts open');
-- is_open = false is reachable only through one of the four reasons
select pg_temp.assert(pg_temp.try_as('service_role', $q$update public.removal_tasks set is_open = false where id = '1166c000-0000-0000-0000-0000000000c1'$q$) = '23514', 'closing without a time and a reason is refused');
select pg_temp.assert(pg_temp.try_as('service_role', $q$update public.removal_tasks set is_open = false, closed_at = now() where id = '1166c000-0000-0000-0000-0000000000c1'$q$) = '23514', 'closing without a reason is refused');
select pg_temp.assert(pg_temp.try_as('service_role', $q$update public.removal_tasks set is_open = false, closed_at = now(), closed_reason = 'removed' where id = '1166c000-0000-0000-0000-0000000000c1'$q$) = '23514', 'a state name is not a reason to close');
select pg_temp.assert(pg_temp.try_as('service_role', $q$update public.removal_tasks set is_open = false, closed_at = now(), closed_reason = 'still_listed' where id = '1166c000-0000-0000-0000-0000000000c1'$q$) = '23514', 'neither is still_listed');
select pg_temp.assert(pg_temp.try_as('service_role', $q$update public.removal_tasks set closed_reason = 'cancelled' where id = '1166c000-0000-0000-0000-0000000000c1'$q$) = '23514', 'a reason on an open case is refused');
select pg_temp.assert(pg_temp.try_as('service_role', $q$update public.removal_tasks set closed_at = now() where id = '1166c000-0000-0000-0000-0000000000c1'$q$) = '23514', 'a close time on an open case is refused');
do $$
declare r text; sid constant uuid := '1166c000-0000-0000-0000-0000000000a1'; cid constant uuid := '1166c000-0000-0000-0000-0000000000c1'; st text;
begin
  -- MPC-11667h: an open, authorised case holds the scan only before submission, and only within 30 days of the scan's own deletion time
  update public.scans set delete_after = now() - interval '5 days' where id = sid;
  foreach st in array array['queued','discovering','found','submitting','awaiting_email'] loop
    update public.removal_tasks set state = st where id = cid;
    perform pg_temp.assert((select public.mpt_scan_is_kept(s) from public.scans s where s.id = sid), st || ': open, authorised, before submission: the scan is held');
  end loop;
  foreach st in array array['submitted','recheck_due','removed','still_listed','blocked','human_required'] loop
    update public.removal_tasks set state = st where id = cid;
    perform pg_temp.assert(not (select public.mpt_scan_is_kept(s) from public.scans s where s.id = sid), st || ': from submission on the scan is released');
  end loop;
  update public.removal_tasks set state = 'queued' where id = cid;
  update public.scans set delete_after = now() - interval '40 days' where id = sid;
  perform pg_temp.assert(not (select public.mpt_scan_is_kept(s) from public.scans s where s.id = sid), 'more than 30 days past its deletion time the hold ends');
  update public.scans set delete_after = now() - interval '5 days' where id = sid;
  delete from public.removal_authorisations where id = '1166c000-0000-0000-0000-0000000000f1';
  perform pg_temp.assert(not (select public.mpt_scan_is_kept(s) from public.scans s where s.id = sid), 'without a signed authorisation the scan is not held');
  insert into public.removal_authorisations (id, user_id, case_id, jurisdiction, scope, document_sha256, signed_at) values ('1166c000-0000-0000-0000-0000000000f1', '1166c000-0000-0000-0000-000000000001', null, 'HK', 'every broker', repeat('b', 64), now());
  perform pg_temp.assert((select public.mpt_scan_is_kept(s) from public.scans s where s.id = sid), 'an authorisation with no case (covers every case of the person) holds it');
  -- each of the four reasons closes the case and releases the scan, whatever the state
  foreach r in array array['cancelled','blocked','subscription_ended','superseded'] loop
    update public.removal_tasks set state = 'queued', is_open = false, closed_at = now(), closed_reason = r where id = cid;
    perform pg_temp.assert(not (select public.mpt_scan_is_kept(s) from public.scans s where s.id = sid), r || ': closed, the scan is released');
    perform pg_temp.assert((select state = 'queued' and not is_open from public.removal_tasks where id = cid), 'closing leaves state alone');
    update public.removal_tasks set is_open = true, closed_at = null, closed_reason = null where id = cid;
  end loop;
  -- a closed case whose state is NOT removed or still_listed also releases it: the guard keys on is_open, not on a state name
  update public.removal_tasks set state = 'queued', is_open = false, closed_at = now(), closed_reason = 'blocked' where id = cid;
  perform pg_temp.assert(not (select public.mpt_scan_is_kept(s) from public.scans s where s.id = sid), 'closed while still before submission: released');
  update public.removal_tasks set is_open = true, closed_at = null, closed_reason = null where id = cid;
  -- the older reasons to keep a scan are unchanged
  update public.removal_tasks set state = 'removed', is_open = false, closed_at = now(), closed_reason = 'cancelled' where id = cid;
  update public.scans set kept_at = now() where id = sid;
  perform pg_temp.assert((select public.mpt_scan_is_kept(s) from public.scans s where s.id = sid), 'kept_at still keeps a scan');
  update public.scans set kept_at = null where id = sid;
end $$;
-- and the purge itself honours it
do $$
declare sid constant uuid := '1166c000-0000-0000-0000-0000000000a1'; cid constant uuid := '1166c000-0000-0000-0000-0000000000c1'; n_events int;
begin
  select count(*) into n_events from public.removal_events;
  update public.scans set delete_after = now() - interval '5 days' where id = sid;
  update public.removal_tasks set state = 'queued', is_open = true, closed_at = null, closed_reason = null where id = cid;
  perform public.mpt_purge_expired_scans(false);
  perform pg_temp.assert(exists (select 1 from public.scans where id = sid), 'an open, authorised case before submission keeps its scan through the purge');
  perform pg_temp.assert(exists (select 1 from public.removal_evidence where id = '1166c000-0000-0000-0000-0000000000e1'), 'and its evidence');
  update public.removal_tasks set state = 'submitted' where id = cid;
  perform public.mpt_purge_expired_scans(false);
  perform pg_temp.assert(not exists (select 1 from public.scans where id = sid), 'once the case is submitted the purge takes the scan');
  perform pg_temp.assert(exists (select 1 from public.removal_tasks where id = cid and signal_id is null), 'but not the case: it survives, unlinked from the scan');
  perform pg_temp.assert(exists (select 1 from public.removal_evidence where id = '1166c000-0000-0000-0000-0000000000e1'), 'nor its evidence rows (and the source URL with them)');
  perform pg_temp.assert((select count(*) = n_events from public.removal_events), 'the anonymous log is untouched');
end $$;

rollback;
select 'mpc-11667c removal spine: all assertions passed';
