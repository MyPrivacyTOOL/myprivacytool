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
  ('1166c000-0000-0000-0000-0000000000a1', '1166c000-0000-0000-0000-000000000001', 'case.test+11667c@example.test', 'web_scan', now(), 'delivered', now());
insert into public.signals (id, scan_id, category, signal_type, severity, data_source) values
  ('1166c000-0000-0000-0000-0000000000b1', '1166c000-0000-0000-0000-0000000000a1', 'broker', 'synthetic', 'low', 'synthetic');
insert into public.removal_tasks (id, user_id, signal_id, broker_name) values
  ('1166c000-0000-0000-0000-0000000000c1', '1166c000-0000-0000-0000-000000000001', '1166c000-0000-0000-0000-0000000000b1', 'Spokeo');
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

-- ===== 6. retention: blocked / human_required hold a scan for 30 days past its own deadline, then stop =====
-- case c1 -> state by state, with the scan's delete_after moved around. delete_after is the time the scan is purged.
do $$
declare st text; sid constant uuid := '1166c000-0000-0000-0000-0000000000a1';
begin
  update public.scans set delete_after = now() - interval '10 days' where id = sid;
  foreach st in array array['blocked','human_required'] loop
    update public.removal_tasks set state = st where id = '1166c000-0000-0000-0000-0000000000c1';
    perform pg_temp.assert((select public.mpt_scan_is_kept(s) from public.scans s where s.id = sid), st || ': 10 days past delete_after, inside the cap: held');
  end loop;
  update public.scans set delete_after = now() - interval '29 days' where id = sid;
  update public.removal_tasks set state = 'blocked' where id = '1166c000-0000-0000-0000-0000000000c1';
  perform pg_temp.assert((select public.mpt_scan_is_kept(s) from public.scans s where s.id = sid), 'blocked: 29 days past, still inside the cap');
  update public.scans set delete_after = now() - interval '31 days' where id = sid;
  foreach st in array array['blocked','human_required'] loop
    update public.removal_tasks set state = st where id = '1166c000-0000-0000-0000-0000000000c1';
    perform pg_temp.assert(not (select public.mpt_scan_is_kept(s) from public.scans s where s.id = sid), st || ': 31 days past delete_after, past the cap: released');
  end loop;
  -- the engine-driven open states keep their hold however old the scan is (the cap is for the two states only a person can move)
  foreach st in array array['queued','discovering','found','submitting','awaiting_email','submitted','recheck_due'] loop
    update public.removal_tasks set state = st where id = '1166c000-0000-0000-0000-0000000000c1';
    perform pg_temp.assert((select public.mpt_scan_is_kept(s) from public.scans s where s.id = sid), st || ': engine-driven, still held');
  end loop;
  foreach st in array array['removed','still_listed'] loop
    update public.removal_tasks set state = st where id = '1166c000-0000-0000-0000-0000000000c1';
    perform pg_temp.assert(not (select public.mpt_scan_is_kept(s) from public.scans s where s.id = sid), st || ': closed, released');
  end loop;
  -- the older reasons to keep a scan are unchanged
  update public.scans set kept_at = now() where id = sid;
  perform pg_temp.assert((select public.mpt_scan_is_kept(s) from public.scans s where s.id = sid), 'kept_at still keeps a scan, past any cap');
  update public.scans set kept_at = null where id = sid;
end $$;
-- and the purge itself honours it: past the cap the scan, its case and its evidence rows go; the anonymous log stays
do $$
declare sid constant uuid := '1166c000-0000-0000-0000-0000000000a1'; n_events int;
begin
  select count(*) into n_events from public.removal_events;
  update public.removal_tasks set state = 'human_required' where id = '1166c000-0000-0000-0000-0000000000c1';
  update public.scans set delete_after = now() - interval '5 days' where id = sid;
  perform public.mpt_purge_expired_scans(false);
  perform pg_temp.assert(exists (select 1 from public.scans where id = sid), 'inside the cap the purge leaves the scan');
  update public.scans set delete_after = now() - interval '31 days' where id = sid;
  perform public.mpt_purge_expired_scans(false);
  perform pg_temp.assert(not exists (select 1 from public.scans where id = sid), 'past the cap the purge takes the scan');
  perform pg_temp.assert(not exists (select 1 from public.removal_tasks where id = '1166c000-0000-0000-0000-0000000000c1'), 'and its case');
  perform pg_temp.assert(not exists (select 1 from public.removal_evidence where id = '1166c000-0000-0000-0000-0000000000e1'), 'and its evidence rows (and the source URL with them)');
  perform pg_temp.assert((select count(*) = n_events from public.removal_events), 'the anonymous log is untouched');
end $$;

rollback;
select 'mpc-11667c removal spine: all assertions passed';
