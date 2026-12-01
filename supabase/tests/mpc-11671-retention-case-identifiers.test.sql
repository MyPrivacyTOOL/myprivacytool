-- MPC-11671, decision 7 section 2.4: assertions for migration 20261201100000_mpc_11671_case_identifiers_retention.sql. Throwaway database only.
-- supabase/tests/run.sh has already applied it once (post-baseline loop); this file applies it twice more. SYNTHETIC identities only (example.test).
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

-- ===== 1. applying it twice changes nothing =====
create temp table shape_before as
  select (select string_agg(column_name || ':' || data_type || ':' || is_nullable || ':' || coalesce(column_default, ''), ',' order by column_name)
            from information_schema.columns where table_schema = 'public' and table_name = 'removal_tasks') as cols,
         (select string_agg(conname || '=' || pg_get_constraintdef(oid), ',' order by conname) from pg_constraint where conrelid = 'public.removal_tasks'::regclass) as cons,
         (select prosrc from pg_proc where oid = 'public.mpt_scan_is_kept(public.scans)'::regprocedure) as fn,
         (select prosrc from pg_proc where oid = 'public.mpt_delete_account(uuid)'::regprocedure) as fn2,
         (select string_agg(tgname, ',' order by tgname) from pg_trigger where tgrelid = 'public.removal_tasks'::regclass and not tgisinternal) as trg;
\i supabase/migrations/20261201100000_mpc_11671_case_identifiers_retention.sql
\i supabase/migrations/20261201100000_mpc_11671_case_identifiers_retention.sql
select pg_temp.assert((select b.cols is not distinct from (select string_agg(column_name || ':' || data_type || ':' || is_nullable || ':' || coalesce(column_default, ''), ',' order by column_name)
                          from information_schema.columns where table_schema = 'public' and table_name = 'removal_tasks') from shape_before b), 'applying twice leaves every column as it was');
select pg_temp.assert((select b.cons is not distinct from (select string_agg(conname || '=' || pg_get_constraintdef(oid), ',' order by conname) from pg_constraint where conrelid = 'public.removal_tasks'::regclass) from shape_before b), 'applying twice leaves every constraint as it was');
select pg_temp.assert((select b.fn is not distinct from (select prosrc from pg_proc where oid = 'public.mpt_scan_is_kept(public.scans)'::regprocedure) from shape_before b), 'the migration does not touch mpt_scan_is_kept: an open case linked to a scan still holds it');
select pg_temp.assert((select b.fn2 is not distinct from (select prosrc from pg_proc where oid = 'public.mpt_delete_account(uuid)'::regprocedure) from shape_before b), 'applying twice leaves mpt_delete_account as it was');
select pg_temp.assert((select b.trg is not distinct from (select string_agg(tgname, ',' order by tgname) from pg_trigger where tgrelid = 'public.removal_tasks'::regclass and not tgisinternal) from shape_before b), 'applying twice leaves the triggers as they were (one standalone trigger)');
select pg_temp.assert((select count(*) = 1 from pg_trigger where tgrelid = 'public.removal_tasks'::regclass and tgname = 'removal_tasks_standalone'), 'the standalone trigger exists once');

-- ===== 2. the columns, and what did NOT change =====
select pg_temp.assert((select count(*) = 3 and bool_and(is_nullable = 'YES' and data_type = 'text') from information_schema.columns where table_schema = 'public' and table_name = 'removal_tasks' and column_name in ('subject_name','subject_city','subject_email_hash')), 'three nullable text columns');
select pg_temp.assert((select is_nullable = 'YES' from information_schema.columns where table_schema = 'public' and table_name = 'removal_tasks' and column_name = 'signal_id'), 'signal_id is nullable');
select pg_temp.assert((select confdeltype = 'c' from pg_constraint where conrelid = 'public.removal_tasks'::regclass and conname = 'removal_tasks_signal_id_fkey'), 'the signal foreign key still CASCADES: a case still linked to its scan is deleted with it');
select pg_temp.assert((select confdeltype = 'c' from pg_constraint where conrelid = 'public.removal_tasks'::regclass and conname = 'removal_tasks_user_id_fkey'), 'deleting a USER still deletes the user''s cases: erasure is not weakened');
select pg_temp.assert((select count(*) = 3 from information_schema.columns where table_schema = 'public' and table_name = 'removal_tasks' and column_name in ('subject_name','subject_city','subject_email_hash') and col_description('public.removal_tasks'::regclass, ordinal_position) like 'MPC-11671%'), 'the columns are commented');

-- ===== 3. fixtures: user 1 with three overdue scans (a1, a2, a3), user 2 with one (a4) =====
insert into public.users (id, email) values ('1167100e-0000-0000-0000-000000000001', 'case.test+11671@example.test'), ('1167100e-0000-0000-0000-000000000002', 'lone.test+11671@example.test');
-- MPC-11667f: an open case holds its scan only when the person has signed an authorisation (case_id null = covers every case of theirs), so both people sign one
insert into public.removal_authorisations (user_id, case_id, jurisdiction, scope, document_sha256, signed_at) values
  ('1167100e-0000-0000-0000-000000000001', null, 'HK', 'discovery, removal', repeat('c', 64), now()),
  ('1167100e-0000-0000-0000-000000000002', null, 'HK', 'discovery, removal', repeat('d', 64), now());
insert into public.scans (id, user_id, email_scanned, source, report_sent_at, delivery_status, delivery_status_at)
  select ('1167100e-0000-0000-0000-0000000000' || n)::uuid, u::uuid, 'scan' || n || '.test+11671@example.test', 'web_scan', now() - interval '9 days', 'delivered', now() - interval '9 days'
    from (values ('a1', '1167100e-0000-0000-0000-000000000001'), ('a2', '1167100e-0000-0000-0000-000000000001'), ('a3', '1167100e-0000-0000-0000-000000000001'), ('a4', '1167100e-0000-0000-0000-000000000002')) v(n, u);
insert into public.signals (id, scan_id, category, signal_type, severity, data_source)
  select ('1167100e-0000-0000-0000-0000000000b' || right(n, 1))::uuid, ('1167100e-0000-0000-0000-0000000000' || n)::uuid, 'broker', 'synthetic', 'low', 'synthetic' from (values ('a1'), ('a2'), ('a4')) v(n);
select pg_temp.assert((select count(*) = 4 and bool_and(delete_after <= now()) from public.scans where id::text like '1167100e-%'), 'all four scans are past their deletion deadline');

-- ===== 4. the identifier columns refuse what is not an identifier =====
insert into public.removal_tasks (id, user_id, signal_id, broker_name, state, listing_url) values
  ('1167100e-0000-0000-0000-0000000000c9', '1167100e-0000-0000-0000-000000000001', '1167100e-0000-0000-0000-0000000000b1', 'Spokeo', 'queued', 'https://example.test/x');
select pg_temp.assert(pg_temp.try_as('service_role', $q$update public.removal_tasks set subject_email_hash = 'jane@example.test' where id = '1167100e-0000-0000-0000-0000000000c9'$q$) = '23514', 'an email address is not accepted where the hash goes');
select pg_temp.assert(pg_temp.try_as('service_role', format($q$update public.removal_tasks set subject_email_hash = %L where id = '1167100e-0000-0000-0000-0000000000c9'$q$, repeat('A', 64))) = '23514', 'upper-case hex is refused');
select pg_temp.assert(pg_temp.try_as('service_role', format($q$update public.removal_tasks set subject_email_hash = %L where id = '1167100e-0000-0000-0000-0000000000c9'$q$, repeat('a', 63))) = '23514', '63 characters is refused');
select pg_temp.assert(pg_temp.try_as('service_role', $q$update public.removal_tasks set subject_name = '' where id = '1167100e-0000-0000-0000-0000000000c9'$q$) = '23514', 'an empty name is refused');
select pg_temp.assert(pg_temp.try_as('service_role', format($q$update public.removal_tasks set subject_city = %L where id = '1167100e-0000-0000-0000-0000000000c9'$q$, repeat('x', 201))) = '23514', 'a 201 character city is refused');
select pg_temp.assert(pg_temp.try_as('service_role', format($q$update public.removal_tasks set subject_name = 'Jane', subject_city = 'Springfield', subject_email_hash = %L where id = '1167100e-0000-0000-0000-0000000000c9'$q$, repeat('a', 64))) = '', 'a valid set is accepted');
select pg_temp.assert((select signal_id is not null from public.removal_tasks where id = '1167100e-0000-0000-0000-0000000000c9'), 'and a queued case stays linked to its scan, however complete');
delete from public.removal_tasks where id = '1167100e-0000-0000-0000-0000000000c9';

-- ===== 5. when does a case let go of its scan? one throwaway case per scenario =====
-- detaches(state, with_identifiers, with_listing, with_submitted_event, open): did the trigger set signal_id to null?
create or replace function pg_temp.detaches(st text, ids boolean, listing boolean, ev boolean, is_op boolean) returns boolean language plpgsql as $$
declare cid uuid := gen_random_uuid(); sig uuid; r boolean;
begin
  insert into public.removal_tasks (id, user_id, signal_id, broker_name, state, listing_url)
    values (cid, '1167100e-0000-0000-0000-000000000001', '1167100e-0000-0000-0000-0000000000b1', 'Spokeo', 'queued', case when listing then 'https://example.test/s' end);
  if ev then insert into public.removal_events (case_id, from_state, to_state) select case_id, 'submitting', 'submitted' from public.removal_tasks where id = cid; end if;
  update public.removal_tasks set state = st,
         subject_name = case when ids then 'Jane Testperson' end, subject_city = case when ids then 'Springfield' end, subject_email_hash = case when ids then repeat('a', 64) end,
         is_open = is_op, closed_at = case when is_op then null else now() end, closed_reason = case when is_op then null else 'cancelled' end
   where id = cid;
  select signal_id is null into r from public.removal_tasks where id = cid;
  delete from public.removal_tasks where id = cid;
  return r;
end $$;
do $$
declare st text; col text;
begin
  foreach st in array array['submitted','recheck_due','removed','still_listed'] loop
    perform pg_temp.assert(pg_temp.detaches(st, true, true, false, true), st || ': open, identifiers, listing: detached');
  end loop;
  foreach st in array array['queued','discovering','found','submitting','awaiting_email','blocked','human_required'] loop
    perform pg_temp.assert(not pg_temp.detaches(st, true, true, false, true), st || ' with identifiers but no submission on record: stays linked');
    perform pg_temp.assert(pg_temp.detaches(st, true, true, true, true), st || ' after a logged submission (a re-filing, or a case sent back): detached');
  end loop;
  perform pg_temp.assert(not pg_temp.detaches('removed', false, true, false, true), 'removed, no identifiers: stays linked (criterion 2, unchanged)');
  perform pg_temp.assert(not pg_temp.detaches('removed', true, false, false, true), 'removed, identifiers but no listing URL: stays linked');
  perform pg_temp.assert(not pg_temp.detaches('removed', false, false, true, true), 'a logged submission alone is not enough: stays linked');
  perform pg_temp.assert(not pg_temp.detaches('removed', true, true, true, false), 'closed: never detaches');
end $$;
-- closing clears the identifiers, wherever the case is, and a closed case leaves no identifiers behind
do $$
declare cid constant uuid := '1167100e-0000-0000-0000-0000000000d1';
begin
  insert into public.removal_tasks (id, user_id, signal_id, broker_name, state, listing_url, subject_name, subject_city, subject_email_hash)
    values (cid, '1167100e-0000-0000-0000-000000000001', '1167100e-0000-0000-0000-0000000000b1', 'Spokeo', 'found', 'https://example.test/d1', 'Jane Testperson', 'Springfield', repeat('a', 64));
  perform pg_temp.assert((select signal_id is not null and subject_name is not null from public.removal_tasks where id = cid), 'a found case keeps its identifiers and its scan link');
  update public.removal_tasks set is_open = false, closed_at = now(), closed_reason = 'cancelled' where id = cid;
  perform pg_temp.assert((select subject_name is null and subject_city is null and subject_email_hash is null and listing_url is not null and signal_id is not null from public.removal_tasks where id = cid), 'closing clears the three identifiers (the case row itself stays)');
  delete from public.removal_tasks where id = cid;
end $$;

-- ===== 6. the purge: the scan goes, the detached case and its evidence stay =====
-- a1: removed, open, identifiers (detaches). a2: removed, open, no identifiers (stays linked, scan held). a3: no case. a4: user 2's scan with a ready case.
insert into public.removal_tasks (id, user_id, signal_id, broker_name, state, listing_url) values
  ('1167100e-0000-0000-0000-0000000000c1', '1167100e-0000-0000-0000-000000000001', '1167100e-0000-0000-0000-0000000000b1', 'Spokeo', 'removed', 'https://example.test/a1'),
  ('1167100e-0000-0000-0000-0000000000c2', '1167100e-0000-0000-0000-000000000001', '1167100e-0000-0000-0000-0000000000b2', 'Spokeo', 'removed', 'https://example.test/a2'),
  ('1167100e-0000-0000-0000-0000000000c4', '1167100e-0000-0000-0000-000000000002', '1167100e-0000-0000-0000-0000000000b4', 'Spokeo', 'removed', 'https://example.test/a4');
select pg_temp.assert((select public.mpt_scan_is_kept(s) from public.scans s where s.id = '1167100e-0000-0000-0000-0000000000a1'), 'before the identifiers: the removed, open case holds its scan (decision 7 criterion 2)');
update public.removal_tasks set subject_name = 'Jane Testperson', subject_city = 'Springfield', subject_email_hash = repeat('a', 64) where id = '1167100e-0000-0000-0000-0000000000c1';
update public.removal_tasks set subject_name = 'Lone Testperson', subject_city = 'Shelbyville', subject_email_hash = repeat('b', 64) where id = '1167100e-0000-0000-0000-0000000000c4';
select pg_temp.assert((select signal_id is null from public.removal_tasks where id = '1167100e-0000-0000-0000-0000000000c1'), 'storing the identifiers detached the case from its scan');
select pg_temp.assert(not (select public.mpt_scan_is_kept(s) from public.scans s where s.id = '1167100e-0000-0000-0000-0000000000a1'), 'so the scan is no longer kept: it can purge');
select pg_temp.assert((select public.mpt_scan_is_kept(s) from public.scans s where s.id = '1167100e-0000-0000-0000-0000000000a2'), 'a2 (no identifiers) is still kept');
insert into public.removal_evidence (case_id, kind, r2_key, sha256, http_status) select case_id, 'html', 'evidence/11671/a1.html', repeat('c', 64), 200 from public.removal_tasks where id = '1167100e-0000-0000-0000-0000000000c1';
do $$
begin
  perform public.mpt_purge_expired_scans(false);
  perform pg_temp.assert(not exists (select 1 from public.scans where id = '1167100e-0000-0000-0000-0000000000a1'), 'a1: the scan was purged');
  perform pg_temp.assert(exists (select 1 from public.removal_tasks where id = '1167100e-0000-0000-0000-0000000000c1' and signal_id is null and is_open and state = 'removed'
                                   and subject_name = 'Jane Testperson' and subject_city = 'Springfield' and subject_email_hash = repeat('a', 64) and listing_url = 'https://example.test/a1'), 'a1: the case survived, detached, identifiers intact');
  perform pg_temp.assert(exists (select 1 from public.removal_evidence e join public.removal_tasks t using (case_id) where t.id = '1167100e-0000-0000-0000-0000000000c1'), 'a1: its evidence survived');
  perform pg_temp.assert(exists (select 1 from public.scans where id = '1167100e-0000-0000-0000-0000000000a2') and exists (select 1 from public.removal_tasks where id = '1167100e-0000-0000-0000-0000000000c2'), 'a2: no identifiers, so the scan and the case are untouched');
  perform pg_temp.assert(not exists (select 1 from public.scans where id = '1167100e-0000-0000-0000-0000000000a3'), 'a3: no case, purged as before');
  perform pg_temp.assert(exists (select 1 from public.users where id = '1167100e-0000-0000-0000-000000000001'), 'user 1 still has a held scan, so the user stays');
  -- MPC-11667g REVERSES the limit that PR 1007 stated here as a test. 1007: "a user with no other scan and no account is purged with the scan, and the user's cases go with the user
  -- (the free-record deletion promise holds)". Now: the SCAN is still purged on schedule (the promise about the scan holds), but the purge keeps the USER ROW while any case of theirs is open,
  -- because deleting the user would cascade-delete a live removal case. The user is deleted by mpt_sweep_closed_case_users once all their cases are closed (tested in mpc-11667g).
  perform pg_temp.assert(not exists (select 1 from public.scans where id = '1167100e-0000-0000-0000-0000000000a4'), 'a4: the scan was purged on schedule');
  perform pg_temp.assert(exists (select 1 from public.users where id = '1167100e-0000-0000-0000-000000000002') and exists (select 1 from public.removal_tasks where id = '1167100e-0000-0000-0000-0000000000c4' and is_open and signal_id is null),
                           'a4 (MPC-11667g): a user with no account but an OPEN case is kept by the purge, and so is the case');
end $$;

-- ===== 7. deleting an account deletes the user's cases, including one that no longer has a scan =====
insert into auth.users (id, email) values ('1167100e-0000-0000-0000-00000000acc1', 'case.test+11671@example.test');
insert into public.accounts (id, email) values ('1167100e-0000-0000-0000-00000000acc1', 'case.test+11671@example.test');
do $$
declare r jsonb;
begin
  perform pg_temp.assert(exists (select 1 from public.removal_tasks where id = '1167100e-0000-0000-0000-0000000000c1' and signal_id is null), 'fixture: the detached case exists');
  r := public.mpt_delete_account('1167100e-0000-0000-0000-00000000acc1');
  perform pg_temp.assert((r->>'account_deleted')::boolean and (r->>'removal_cases_deleted')::int = 2 and r ? 'scans_deleted' and r ? 'web_scans_deleted' and r ? 'deleted_at', 'the result keeps its old keys and counts the cases: ' || r::text);
  perform pg_temp.assert(not exists (select 1 from public.removal_tasks where user_id = '1167100e-0000-0000-0000-000000000001'), 'no case of that user is left, detached or not');
  perform pg_temp.assert(not exists (select 1 from public.removal_evidence where r2_key = 'evidence/11671/a1.html'), 'and the evidence went with its case');
end $$;

rollback;
select 'mpc-11671 retention: all assertions passed';
