-- MPC-11671, decision 7 section 2.4 (owner chose "build 2.4", 2026-11-30): a scan must not be kept indefinitely merely because a removal case stays open.
-- Idempotent: applying it twice changes nothing and errors on nothing. NOT applied by merging: deploy-supabase.yml is manual.
--
-- How it works, in one paragraph. A case holds its scan only through removal_tasks.signal_id -> signals -> scans, and mpt_scan_is_kept (decision 7, criterion 1) holds a scan
-- while a case linked to it is open. This migration lets an open case let go of the scan: once a case is OPEN, has REACHED `submitted`, and CARRIES its identifiers (name, city,
-- email hash, listing URL), a trigger sets its signal_id to null. The case no longer joins to the scan, so the scan purges on its normal schedule; the case, its evidence and its
-- monthly re-check carry on from what is stored on the case. mpt_scan_is_kept itself is NOT changed: it still says an open case linked to a scan holds that scan.
--
-- What this adds
--   1. removal_tasks.subject_name, subject_city, subject_email_hash: the minimum a re-check needs to recognise the person. The hash is the lowercase SHA-256 hex of the
--      lower-cased, trimmed email, never the email. The listing URL is the existing listing_url. No phone, address, email or scan data is copied.
--   2. removal_tasks.signal_id is nullable. Its foreign key is NOT changed (still ON DELETE CASCADE), so every case that is still linked to a scan is deleted with it exactly
--      as before: a closed case, a case that is not yet submitted, a case with no identifiers.
--   3. Trigger removal_tasks_standalone (BEFORE INSERT OR UPDATE): detaches a ready case as above, and CLEARS the three identifiers when a case is closed (is_open = false),
--      so a closed case keeps none of them.
--   4. mpt_delete_account also deletes the removal cases of the account's user. Before, a case went with the account's scans through signal_id; a detached case would have
--      outlived the account deletion. Same signature, attributes and grants; the result gains one key, removal_cases_deleted.
--
-- What changes for decision 7 criterion 2 ("a removed case with is_open = true still blocks the purge"): it holds for every removed, open case that is still linked to its
-- scan, which is every case without stored identifiers, and so every row that exists today. A removed, open case that has its identifiers is detached and no longer blocks.
--
-- Limits, stated plainly
--   - user_id is not touched. Deleting a user (an erasure request, or the free-record purge of a user with no account and no other scan) still deletes the user's cases.
--     A case outlives its scan only for a user who outlives it, in practice a paying customer, who has an account.
--   - A customer whose account email equals the scanned email keeps the scan anyway (mpt_scan_is_kept clause 3). This changes nothing for them.
--   - Detaching is one way: signal_id is never set back. A closed case keeps its row, its evidence rows and its log, but no identifiers. Deleting closed cases and their
--     evidence is a separate retention decision and is not made here.
--   - Nothing writes the identifiers yet: the engine's submit step is not built (workers/mpt-removal/lib/subject.js builds the patch it will write).
--
-- ROLLBACK (loses the identifier columns; cases that were detached stay detached, with signal_id null):
--   drop trigger if exists removal_tasks_standalone on public.removal_tasks;
--   drop function if exists public.removal_tasks_standalone();
--   alter table public.removal_tasks drop constraint if exists removal_tasks_subject_name_check, drop constraint if exists removal_tasks_subject_city_check,
--     drop constraint if exists removal_tasks_subject_email_hash_check, drop column if exists subject_name, drop column if exists subject_city, drop column if exists subject_email_hash;
--   -- and put mpt_delete_account back to the 20261127060000 body (without the removal_tasks delete).

-- ===== 1. the identifiers on the case =====
alter table public.removal_tasks
  add column if not exists subject_name       text,
  add column if not exists subject_city       text,
  add column if not exists subject_email_hash text;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.removal_tasks'::regclass and conname = 'removal_tasks_subject_name_check') then
    alter table public.removal_tasks add constraint removal_tasks_subject_name_check check (subject_name is null or char_length(subject_name) between 1 and 200);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.removal_tasks'::regclass and conname = 'removal_tasks_subject_city_check') then
    alter table public.removal_tasks add constraint removal_tasks_subject_city_check check (subject_city is null or char_length(subject_city) between 1 and 200);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.removal_tasks'::regclass and conname = 'removal_tasks_subject_email_hash_check') then
    -- a hash only: 64 lowercase hex characters can never be an email address
    alter table public.removal_tasks add constraint removal_tasks_subject_email_hash_check check (subject_email_hash is null or subject_email_hash ~ '^[0-9a-f]{64}$');
  end if;
end $$;

comment on column public.removal_tasks.subject_name       is 'MPC-11671 (decision 7, 2.4). The name as it appears on the listing, kept ON THE CASE so the monthly re-check does not need the scan. Null until the engine stores it. Deleted with the case.';
comment on column public.removal_tasks.subject_city       is 'MPC-11671 (decision 7, 2.4). The city on the listing, kept on the case for the re-check. Null until stored.';
comment on column public.removal_tasks.subject_email_hash is 'MPC-11671 (decision 7, 2.4). Lowercase SHA-256 hex of the lower-cased, trimmed email. A hash only, never the email. Null until stored.';

-- ===== 2. a case may exist without a scan =====
alter table public.removal_tasks alter column signal_id drop not null;

-- ===== 3. detach a ready case, clear a closed one =====
create or replace function public.removal_tasks_standalone() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not new.is_open then
    -- closed: keep no identifiers
    new.subject_name := null; new.subject_city := null; new.subject_email_hash := null;
  elsif new.signal_id is not null
    and new.subject_name is not null and new.subject_city is not null and new.subject_email_hash is not null and new.listing_url is not null
    and (new.state in ('submitted', 'recheck_due', 'removed', 'still_listed')
         or exists (select 1 from public.removal_events e where e.case_id = new.case_id and e.to_state = 'submitted'))
  then
    -- open, submitted and holding its identifiers: it can stand without the scan
    new.signal_id := null;
  end if;
  return new;
end $$;

drop trigger if exists removal_tasks_standalone on public.removal_tasks;
create trigger removal_tasks_standalone before insert or update on public.removal_tasks for each row execute function public.removal_tasks_standalone();

-- ===== 4. account deletion deletes the cases too =====
create or replace function public.mpt_delete_account(p_account uuid) returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare n_web int := 0; n_scans int := 0; n_acc int := 0; n_cases int := 0; ids_web uuid[]; ids_scans uuid[];
begin
  select coalesce(array_agg(web_scan_id), '{}'), coalesce(array_agg(scans_id) filter (where scans_id is not null), '{}') into ids_web, ids_scans
    from public.account_scans where account_id = p_account;
  delete from public.web_scans where id = any(ids_web);
  get diagnostics n_web = row_count;
  delete from public.scans where id = any(ids_scans);
  get diagnostics n_scans = row_count;
  -- MPC-11671: a removal case that has let go of its scan would otherwise outlive the account. Cases (and, through case_id, their evidence) of the account's user go too.
  delete from public.removal_tasks where user_id in (select u.id from public.users u where lower(u.email) = (select a.email from public.accounts a where a.id = p_account));
  get diagnostics n_cases = row_count;
  delete from public.accounts where id = p_account;
  get diagnostics n_acc = row_count;
  return jsonb_build_object('account_deleted', n_acc > 0, 'web_scans_deleted', n_web, 'scans_deleted', n_scans, 'removal_cases_deleted', n_cases, 'deleted_at', now());
end $$;
