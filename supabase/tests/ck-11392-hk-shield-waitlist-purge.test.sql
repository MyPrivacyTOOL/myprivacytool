-- CK-11392: assertions for mpt_purge_hk_shield_waitlist (the 12-month deletion the Spam Shield waitlist form promises).
-- SYNTHETIC identities only (example.test). Throwaway database only. Every check RAISES on failure and the file rolls back.
begin;
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
  $$ begin if cond is distinct from true then raise exception 'ASSERTION FAILED: %', msg; end if; end $$;
create or replace function pg_temp.try_as(role_name text, stmt text) returns text language plpgsql as
  $$ begin
       execute format('set local role %I', role_name);
       begin execute stmt; exception when others then reset role; return sqlstate; end;
       reset role; return '';
     end $$;

-- access: service_role only, for the function and the log
select pg_temp.assert(pg_temp.try_as('anon', 'select public.mpt_purge_hk_shield_waitlist()') = '42501', 'anon cannot run the purge');
select pg_temp.assert(pg_temp.try_as('authenticated', 'select public.mpt_purge_hk_shield_waitlist()') = '42501', 'authenticated cannot run the purge');
select pg_temp.assert(pg_temp.try_as('anon', 'select 1 from public.hk_shield_waitlist_purge_log') = '42501', 'anon cannot read the purge log');
select pg_temp.assert(pg_temp.try_as('authenticated', 'select 1 from public.hk_shield_waitlist_purge_log') = '42501', 'authenticated cannot read the purge log');
select pg_temp.assert(pg_temp.try_as('service_role', 'select public.mpt_purge_hk_shield_waitlist()') = '', 'service_role can run a dry run');
select pg_temp.assert(not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'hk_shield_waitlist_purge_log' and column_name ~* 'mail|address|ip'), 'purge log has counts only, no address column');

-- nothing is scheduled by the migration (pg_cron is absent on the throwaway database; where present, no job may call the function)
do $$ begin
  if to_regclass('cron.job') is not null then
    if exists (select 1 from cron.job where command ilike '%mpt_purge_hk_shield_waitlist%') then
      raise exception 'ASSERTION FAILED: a cron job calls the purge';
    end if;
  end if;
end $$;

-- fixtures. A: 13 months old. B: 12 months and 1 day old. C: 11 months old. D: 1 day old.
delete from public.hk_shield_waitlist_purge_log;
insert into public.hk_shield_waitlist (created_at, language, platform, email, consent) values
  (now() - interval '13 months',            'en',  'android', 'ayla.test+11392@example.test', true),
  (now() - interval '12 months 1 day',      'yue', 'ios',     'bee.test+11392@example.test',  true),
  (now() - interval '11 months',            'en',  'other',   'cato.test+11392@example.test', true),
  (now() - interval '1 day',                'yue', 'android', 'dara.test+11392@example.test', true);
select pg_temp.assert((select count(*) = 4 from public.hk_shield_waitlist where email like '%+11392@example.test'), 'four fixture rows');

-- the default call is a DRY RUN: it counts the two rows older than 12 months and deletes nothing
select pg_temp.assert((public.mpt_purge_hk_shield_waitlist()->>'dry_run')::boolean is true, 'the default call is a dry run');
select pg_temp.assert((public.mpt_purge_hk_shield_waitlist()->>'rows_matched')::int = 2, 'the dry run counts A and B');
select pg_temp.assert((public.mpt_purge_hk_shield_waitlist()->>'rows_deleted')::int = 0, 'the dry run reports 0 deleted');
select pg_temp.assert((select count(*) = 4 from public.hk_shield_waitlist where email like '%+11392@example.test'), 'a dry run deletes 0 rows');
select pg_temp.assert((public.mpt_purge_hk_shield_waitlist(p_dry_run => true)->>'rows_matched')::int = 2, 'an explicit dry run counts the same');

-- refusals: a future cutoff (even on a dry run), nulls, and a real run newer than 12 months without the early flag
select pg_temp.assert(pg_temp.try_as('service_role', 'select public.mpt_purge_hk_shield_waitlist(now() + interval ''1 day'')') = 'P0001', 'a future cutoff is refused on a dry run');
select pg_temp.assert(pg_temp.try_as('service_role', 'select public.mpt_purge_hk_shield_waitlist(now() + interval ''1 day'', false, true)') = 'P0001', 'a future cutoff is refused on a real run, even with the early flag');
select pg_temp.assert(pg_temp.try_as('service_role', 'select public.mpt_purge_hk_shield_waitlist(null)') = 'P0001', 'a null cutoff is refused');
select pg_temp.assert(pg_temp.try_as('service_role', 'select public.mpt_purge_hk_shield_waitlist(now() - interval ''12 months'', null)') = 'P0001', 'a null dry_run is refused');
select pg_temp.assert(pg_temp.try_as('service_role', 'select public.mpt_purge_hk_shield_waitlist(now() - interval ''6 months'', false)') = 'P0001', 'a real run newer than 12 months is refused without the early flag');
select pg_temp.assert((select count(*) = 4 from public.hk_shield_waitlist where email like '%+11392@example.test'), 'refused calls delete 0 rows');
select pg_temp.assert((public.mpt_purge_hk_shield_waitlist(now() - interval '6 months', true)->>'rows_matched')::int = 3, 'a dry run may use an earlier cutoff and counts A, B and C');
select pg_temp.assert((select count(*) = 4 from public.hk_shield_waitlist where email like '%+11392@example.test'), 'that dry run deleted 0 rows');

-- a REAL run with the default cutoff deletes only the rows older than 12 months, and only those
select pg_temp.assert((public.mpt_purge_hk_shield_waitlist(p_dry_run => false)->>'rows_deleted')::int = 2, 'the real run deletes A and B');
select pg_temp.assert((select count(*) = 2 from public.hk_shield_waitlist where email like '%+11392@example.test'), 'two rows remain');
select pg_temp.assert(not exists (select 1 from public.hk_shield_waitlist where email in ('ayla.test+11392@example.test', 'bee.test+11392@example.test')), 'A and B are gone');
select pg_temp.assert((select count(*) = 2 from public.hk_shield_waitlist where email in ('cato.test+11392@example.test', 'dara.test+11392@example.test')), 'C and D are kept');
select pg_temp.assert((public.mpt_purge_hk_shield_waitlist()->>'rows_matched')::int = 0, 'nothing older than 12 months is left');

-- the early flag lets a real run use a newer cutoff (only with Chris's written approval in practice): it removes C and keeps D
select pg_temp.assert((public.mpt_purge_hk_shield_waitlist(now() - interval '6 months', false, true)->>'rows_deleted')::int = 1, 'the early flag deletes C');
select pg_temp.assert((select count(*) = 1 from public.hk_shield_waitlist where email = 'dara.test+11392@example.test'), 'D is kept');

-- the log: one counts-only row per successful run (dry runs and real runs), kind and counts as expected
select pg_temp.assert((select count(*) filter (where kind = 'purge') = 2 and count(*) filter (where kind = 'dry_run') >= 3 from public.hk_shield_waitlist_purge_log), 'the log has the two real runs and the dry runs');
select pg_temp.assert((select rows_deleted = 2 from public.hk_shield_waitlist_purge_log where kind = 'purge' and note = '12 months after signup'), 'the default real run is logged with 2 deleted');
select pg_temp.assert((select count(*) = 0 from public.hk_shield_waitlist_purge_log where rows_deleted > rows_matched), 'never more deleted than matched');
rollback;
select 'ck-11392 hk shield waitlist purge: all assertions passed';
