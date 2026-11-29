-- MPC-11667c (decision 7, MPC-11671): assertions for migration 20261129070000_mpc_11667c_lifecycle_is_open.sql. Throwaway database only.
-- supabase/tests/run.sh has already applied it once (post-baseline loop); this file applies it twice more, over legacy rows too. SYNTHETIC identities only.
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

-- ===== 1. applying it twice is clean: nothing changes, nothing errors =====
create temp table shape_before as
  select (select string_agg(column_name || ':' || data_type || ':' || is_nullable || ':' || coalesce(column_default, ''), ',' order by column_name)
            from information_schema.columns where table_schema = 'public' and table_name = 'removal_tasks') as cols,
         (select string_agg(conname || '=' || pg_get_constraintdef(oid), ',' order by conname) from pg_constraint where conrelid = 'public.removal_tasks'::regclass) as cons,
         (select string_agg(indexname, ',' order by indexname) from pg_indexes where schemaname = 'public' and tablename = 'removal_tasks') as idx,
         (select pg_get_functiondef('public.mpt_scan_is_kept(public.scans)'::regprocedure)) as fn;
\i supabase/migrations/20261129070000_mpc_11667c_lifecycle_is_open.sql
\i supabase/migrations/20261129070000_mpc_11667c_lifecycle_is_open.sql
select pg_temp.assert((select b.cols is not distinct from (select string_agg(column_name || ':' || data_type || ':' || is_nullable || ':' || coalesce(column_default, ''), ',' order by column_name)
                          from information_schema.columns where table_schema = 'public' and table_name = 'removal_tasks') from shape_before b), 'applying twice leaves every column as it was');
select pg_temp.assert((select b.cons is not distinct from (select string_agg(conname || '=' || pg_get_constraintdef(oid), ',' order by conname) from pg_constraint where conrelid = 'public.removal_tasks'::regclass) from shape_before b), 'applying twice leaves every constraint as it was');
select pg_temp.assert((select b.idx is not distinct from (select string_agg(indexname, ',' order by indexname) from pg_indexes where schemaname = 'public' and tablename = 'removal_tasks') from shape_before b), 'applying twice leaves every index as it was');
select pg_temp.assert((select b.fn is not distinct from pg_get_functiondef('public.mpt_scan_is_kept(public.scans)'::regprocedure) from shape_before b), 'applying twice leaves mpt_scan_is_kept as it was');

-- ===== 2. the three columns, as the decision gives them =====
select pg_temp.assert((select data_type = 'boolean' and is_nullable = 'NO' and column_default = 'true' from information_schema.columns where table_schema = 'public' and table_name = 'removal_tasks' and column_name = 'is_open'), 'is_open boolean not null default true');
select pg_temp.assert((select data_type = 'timestamp with time zone' and is_nullable = 'YES' and column_default is null from information_schema.columns where table_schema = 'public' and table_name = 'removal_tasks' and column_name = 'closed_at'), 'closed_at timestamptz, nullable');
select pg_temp.assert((select data_type = 'text' and is_nullable = 'YES' and column_default is null from information_schema.columns where table_schema = 'public' and table_name = 'removal_tasks' and column_name = 'closed_reason'), 'closed_reason text, nullable');
select pg_temp.assert((select pg_get_constraintdef(oid) ~ 'cancelled.*blocked.*subscription_ended.*superseded' from pg_constraint where conrelid = 'public.removal_tasks'::regclass and conname = 'removal_tasks_closed_reason_check'), 'closed_reason names the four reasons');
select pg_temp.assert((select count(*) = 3 from information_schema.columns where table_schema = 'public' and table_name = 'removal_tasks' and column_name in ('is_open','closed_at','closed_reason') and col_description('public.removal_tasks'::regclass, ordinal_position) like 'MPC-11667c.%'), 'the three columns are commented');

-- ===== 3. the guard keys on is_open, not on a list of state names =====
select pg_temp.assert((select pg_get_functiondef('public.mpt_scan_is_kept(public.scans)'::regprocedure) ~ 'r\.is_open'), 'mpt_scan_is_kept reads r.is_open');
select pg_temp.assert((select pg_get_functiondef('public.mpt_scan_is_kept(public.scans)'::regprocedure) !~ 'not in'), 'and no longer lists state names');
select pg_temp.assert((select prosecdef and provolatile = 's' and prorettype = 'boolean'::regtype from pg_proc where oid = 'public.mpt_scan_is_kept(public.scans)'::regprocedure), 'same attributes: security definer, stable, boolean');

-- ===== 4. backfill: every row that existed before is open =====
-- Prove it by taking the columns away, inserting legacy rows (each in a different state, some closed in the old sense) and applying the migration over them.
alter table public.removal_tasks drop constraint removal_tasks_closed_consistent, drop constraint removal_tasks_closed_reason_check,
  drop column is_open, drop column closed_at, drop column closed_reason;
insert into public.users (id, email) values ('1166700c-0000-0000-0000-000000000001', 'lifecycle.test+11667c@example.test');
insert into public.scans (id, user_id, email_scanned, source, report_sent_at, delivery_status, delivery_status_at) values
  ('1166700c-0000-0000-0000-0000000000a1', '1166700c-0000-0000-0000-000000000001', 'rm.test+11667c@example.test',  'web_scan', now() - interval '9 days', 'delivered', now() - interval '9 days'),
  ('1166700c-0000-0000-0000-0000000000a2', '1166700c-0000-0000-0000-000000000001', 'sl.test+11667c@example.test',  'web_scan', now() - interval '9 days', 'delivered', now() - interval '9 days'),
  ('1166700c-0000-0000-0000-0000000000a3', '1166700c-0000-0000-0000-000000000001', 'cl.test+11667c@example.test',  'web_scan', now() - interval '9 days', 'delivered', now() - interval '9 days'),
  ('1166700c-0000-0000-0000-0000000000a4', '1166700c-0000-0000-0000-000000000001', 'none.test+11667c@example.test','web_scan', now() - interval '9 days', 'delivered', now() - interval '9 days');
insert into public.signals (id, scan_id, category, signal_type, severity, data_source) values
  ('1166700c-0000-0000-0000-0000000000b1', '1166700c-0000-0000-0000-0000000000a1', 'broker', 'synthetic', 'low', 'synthetic'),
  ('1166700c-0000-0000-0000-0000000000b2', '1166700c-0000-0000-0000-0000000000a2', 'broker', 'synthetic', 'low', 'synthetic'),
  ('1166700c-0000-0000-0000-0000000000b3', '1166700c-0000-0000-0000-0000000000a3', 'broker', 'synthetic', 'low', 'synthetic');
insert into public.removal_tasks (id, user_id, signal_id, broker_name, state) values
  ('1166700c-0000-0000-0000-0000000000c1', '1166700c-0000-0000-0000-000000000001', '1166700c-0000-0000-0000-0000000000b1', 'Spokeo', 'removed'),
  ('1166700c-0000-0000-0000-0000000000c2', '1166700c-0000-0000-0000-000000000001', '1166700c-0000-0000-0000-0000000000b2', 'Spokeo', 'still_listed'),
  ('1166700c-0000-0000-0000-0000000000c3', '1166700c-0000-0000-0000-000000000001', '1166700c-0000-0000-0000-0000000000b3', 'Spokeo', 'recheck_due');
\i supabase/migrations/20261129070000_mpc_11667c_lifecycle_is_open.sql
select pg_temp.assert((select count(*) = 3 and bool_and(is_open) and bool_and(closed_at is null) and bool_and(closed_reason is null) from public.removal_tasks where id::text like '1166700c-%'), 'every existing row is open after the migration, removed and still_listed included');
select pg_temp.assert((select string_agg(state, ',' order by state) = 'recheck_due,removed,still_listed' from public.removal_tasks where id::text like '1166700c-%'), 'and no state was touched');
-- a second apply must not reopen what has since been closed
update public.removal_tasks set is_open = false, closed_at = now(), closed_reason = 'cancelled' where id = '1166700c-0000-0000-0000-0000000000c3';
\i supabase/migrations/20261129070000_mpc_11667c_lifecycle_is_open.sql
select pg_temp.assert((select not is_open and closed_reason = 'cancelled' from public.removal_tasks where id = '1166700c-0000-0000-0000-0000000000c3'), 're-applying does not reopen a closed case');

-- ===== 5. is_open = false only through the four reasons =====
select pg_temp.assert(pg_temp.try_as('service_role', $q$update public.removal_tasks set is_open = false where id = '1166700c-0000-0000-0000-0000000000c1'$q$) = '23514', 'closing with no reason and no time is refused');
select pg_temp.assert(pg_temp.try_as('service_role', $q$update public.removal_tasks set is_open = false, closed_at = now() where id = '1166700c-0000-0000-0000-0000000000c1'$q$) = '23514', 'closing with a time but no reason is refused');
select pg_temp.assert(pg_temp.try_as('service_role', $q$update public.removal_tasks set is_open = false, closed_reason = 'cancelled' where id = '1166700c-0000-0000-0000-0000000000c1'$q$) = '23514', 'closing with a reason but no time is refused');
select pg_temp.assert(pg_temp.try_as('service_role', $q$update public.removal_tasks set closed_reason = 'cancelled', closed_at = now() where id = '1166700c-0000-0000-0000-0000000000c1'$q$) = '23514', 'a reason on an open case is refused');
do $$
declare r text;
begin
  foreach r in array array['removed','still_listed','human_required','recheck_exhausted','timeout','Cancelled',''] loop
    perform pg_temp.assert(pg_temp.try_as('service_role', format($q$update public.removal_tasks set is_open = false, closed_at = now(), closed_reason = %L where id = '1166700c-0000-0000-0000-0000000000c1'$q$, r)) = '23514', 'reason ' || quote_literal(r) || ' is refused');
  end loop;
  foreach r in array array['cancelled','blocked','subscription_ended','superseded'] loop
    perform pg_temp.assert(pg_temp.try_as('service_role', format($q$update public.removal_tasks set is_open = false, closed_at = now(), closed_reason = %L where id = '1166700c-0000-0000-0000-0000000000c1'$q$, r)) = '', 'reason ' || r || ' is accepted');
  end loop;
end $$;
select pg_temp.assert(pg_temp.try_as('service_role', $q$update public.removal_tasks set is_open = true, closed_at = null, closed_reason = null where id = '1166700c-0000-0000-0000-0000000000c1'$q$) = '', 'a case can be reopened (all three cleared together)');
select pg_temp.assert(pg_temp.try_as('service_role', $q$update public.removal_tasks set state = 'human_required', attempts = 3 where id = '1166700c-0000-0000-0000-0000000000c1'$q$) = '', 'the engine writes state and attempts without touching the closure columns');
select pg_temp.assert((select is_open and closed_at is null and closed_reason is null from public.removal_tasks where id = '1166700c-0000-0000-0000-0000000000c1'), 'and the case is still open');
select pg_temp.assert(pg_temp.try_as('service_role', $q$update public.removal_tasks set attempts = -1 where id = '1166700c-0000-0000-0000-0000000000c1'$q$) = '23514', 'attempts stays non-negative (the retry counter)');

-- ===== 6. the purge: an OPEN case holds its scan whatever its state; a closed one does not =====
-- c1 removed (open), c2 still_listed (open), c3 closed (recheck_due, cancelled). a4 has no case.
update public.removal_tasks set state = 'removed' where id = '1166700c-0000-0000-0000-0000000000c1';
update public.removal_tasks set state = 'still_listed' where id = '1166700c-0000-0000-0000-0000000000c2';
select pg_temp.assert((select public.mpt_scan_is_kept(s) from public.scans s where s.id = '1166700c-0000-0000-0000-0000000000a1'), 'removed with is_open = true: the scan is kept');
select pg_temp.assert((select public.mpt_scan_is_kept(s) from public.scans s where s.id = '1166700c-0000-0000-0000-0000000000a2'), 'still_listed with is_open = true: the scan is kept');
select pg_temp.assert(not (select public.mpt_scan_is_kept(s) from public.scans s where s.id = '1166700c-0000-0000-0000-0000000000a3'), 'closed (is_open = false), whatever the state: the scan is not kept');
select pg_temp.assert(not (select public.mpt_scan_is_kept(s) from public.scans s where s.id = '1166700c-0000-0000-0000-0000000000a4'), 'no case: the scan is not kept');
select pg_temp.assert((select count(*) = 4 and bool_and(delete_after <= now()) from public.scans where id::text like '1166700c-%'), 'all four scans are past their deletion deadline, so the purge below is a real test');
do $$
declare r jsonb;
begin
  r := public.mpt_purge_expired_scans(false);
  perform pg_temp.assert(exists (select 1 from public.scans where id = '1166700c-0000-0000-0000-0000000000a1') and exists (select 1 from public.removal_tasks where id = '1166700c-0000-0000-0000-0000000000c1'), 'the purge left the scan and the case of a removed, open case');
  perform pg_temp.assert(exists (select 1 from public.scans where id = '1166700c-0000-0000-0000-0000000000a2') and exists (select 1 from public.removal_tasks where id = '1166700c-0000-0000-0000-0000000000c2'), 'the purge left the scan and the case of a still_listed, open case');
  perform pg_temp.assert(not exists (select 1 from public.scans where id in ('1166700c-0000-0000-0000-0000000000a3', '1166700c-0000-0000-0000-0000000000a4')), 'the closed and the case-less scans were purged');
  perform pg_temp.assert(not exists (select 1 from public.removal_tasks where id = '1166700c-0000-0000-0000-0000000000c3'), 'and the closed case went with its scan');
  perform pg_temp.assert((r->>'scans')::int = 2, 'exactly two scans were purged: ' || r::text);
end $$;
-- closing the removed case (for any of the four reasons) releases its scan at the next purge
update public.removal_tasks set is_open = false, closed_at = now(), closed_reason = 'subscription_ended' where id = '1166700c-0000-0000-0000-0000000000c1';
select pg_temp.assert(not (select public.mpt_scan_is_kept(s) from public.scans s where s.id = '1166700c-0000-0000-0000-0000000000a1'), 'once closed, the removed case no longer holds its scan');
do $$ begin perform public.mpt_purge_expired_scans(false); end $$;
select pg_temp.assert(not exists (select 1 from public.scans where id = '1166700c-0000-0000-0000-0000000000a1'), 'and the next purge takes it');
-- the older reasons to keep a scan are unchanged
select pg_temp.assert((select public.mpt_scan_is_kept(s) from (select s0.* from public.scans s0 where s0.id = '1166700c-0000-0000-0000-0000000000a2') s), 'a still_listed case still holds its scan after all that');
update public.scans set kept_at = now() where id = '1166700c-0000-0000-0000-0000000000a2';
update public.removal_tasks set is_open = false, closed_at = now(), closed_reason = 'blocked' where id = '1166700c-0000-0000-0000-0000000000c2';
select pg_temp.assert((select public.mpt_scan_is_kept(s) from public.scans s where s.id = '1166700c-0000-0000-0000-0000000000a2'), 'kept_at still keeps a scan whose case is closed');

rollback;
select 'mpc-11667c lifecycle is_open: all assertions passed';
