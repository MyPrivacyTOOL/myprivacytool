-- MPC-11667d: removal retention, the "no name" design (owner choice 2026-12-01: "go with 1010", over the MPC-11671 name-storing design). DRAFT FOR OWNER REVIEW:
-- NOT applied to production, and not to be applied until Chris says so. Idempotent: applying it twice changes nothing and errors on nothing.
--
-- Where this starts from. Production already has 20261201100000_mpc_11671_case_identifiers_retention (PR 1007): removal_tasks.subject_name, subject_city, subject_email_hash;
-- signal_id nullable (foreign key still ON DELETE CASCADE); a trigger removal_tasks_standalone that detaches a submitted case holding all identifiers; mpt_delete_account deleting a
-- user's cases. mpt_scan_is_kept (20261129100000) still holds a scan for as long as any linked case is open. Nothing writes the identifiers yet and removal_tasks holds 0 rows.
--
-- What this changes
--   1. The person's NAME is no longer stored on the case. subject_name and its CHECK are dropped. The drop REFUSES (raises) if any row holds a name: nothing is silently destroyed.
--   2. removal_tasks.signal_id foreign key becomes ON DELETE SET NULL: purging a scan leaves the case, its evidence and its events, with signal_id null. user_id stays ON DELETE
--      CASCADE, so erasing a person still erases their cases. This replaces the trigger that detached a case from its scan: the trigger is dropped.
--   3. A closed case keeps no identifiers: a new trigger clears subject_city and subject_email_hash when is_open becomes false (the old trigger did this for all three).
--   4. mpt_scan_is_kept holds a scan for a removal case only while the case is open AND before `submitted` (queued, discovering, found, submitting, awaiting_email) AND a signed
--      removal_authorisations row covers it (that case, or one with no case = all the person's cases) AND never longer than 30 days past the scan's own deletion time (the
--      MPC-8659 precedent). kept_at, account_scans and accounts are unchanged. Decision 7 criterion 2 ("a removed case with is_open = true still blocks the purge") no longer holds:
--      a case released at `submitted` carries on, and is re-checked monthly, without its scan.
--
-- Consequences to read before this is applied
--   - WITHOUT A NAME THE MONTHLY RE-CHECK CANNOT RECOGNISE THE PERSON. workers/mpt-removal verify() decides "listed" and "gone" using full_name and city; with no name,
--     lib/subject.js personFromCase returns null and every check that needs the person comes back `unknown`. That is safe (never `removed`) but it means a case released from its scan
--     can only be confirmed removed by a 404 / 410 page plus a search that can still match the person, and the search signal cannot. Until the re-check can recognise the listing
--     from the listing URL and city alone (a Worker change, not SQL), a released case stays `unknown`. This is not solved here.
--   - mpt_purge_free_records can still delete a free user's row, and so their cases (user_id cascades), when no scan or account remains for them. Not changed: it is a deletion path.
--   - When the 30-day cap lapses the hold ends silently; moving the case to human_required is Worker work.
--   - The 24h / 4h deletion-countdown notices use mpt_scan_is_kept, so a scan held for a case still gets no countdown while held.
--   - The identifiers (subject_city, subject_email_hash) need the privacy owner's agreement (MPC-11663) before anything writes them.
--
-- ROLLBACK (nothing depends on it yet; use only if applied):
--   drop trigger if exists removal_tasks_clear_identifiers on public.removal_tasks;  drop function if exists public.removal_tasks_clear_identifiers();
--   -- the foreign key, only after deleting or re-linking any row whose signal_id is NULL:
--   --   alter table public.removal_tasks drop constraint removal_tasks_signal_id_fkey,
--   --     add constraint removal_tasks_signal_id_fkey foreign key (signal_id) references public.signals(id) on delete cascade;
--   alter table public.removal_tasks add column if not exists subject_name text;
--   -- put mpt_scan_is_kept back to the 20261129100000 body (last clause: ... where g.scan_id = p_scan.id and r.is_open), and re-create the 20261201100000 trigger removal_tasks_standalone.

-- ===== 1. no name on the case =====
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'removal_tasks' and column_name = 'subject_name') then
    if exists (select 1 from public.removal_tasks where subject_name is not null) then
      raise exception 'removal_tasks.subject_name holds a name; not dropping it. Decide what to do with the stored names first.' using errcode = 'P0001';
    end if;
    alter table public.removal_tasks drop constraint if exists removal_tasks_subject_name_check;
    alter table public.removal_tasks drop column subject_name;
  end if;
end $$;

-- ===== 2. the case survives the purge of its scan =====
alter table public.removal_tasks alter column signal_id drop not null;
do $$
begin
  if (select confdeltype from pg_constraint where conrelid = 'public.removal_tasks'::regclass and conname = 'removal_tasks_signal_id_fkey') is distinct from 'n' then
    alter table public.removal_tasks drop constraint if exists removal_tasks_signal_id_fkey;
    alter table public.removal_tasks add constraint removal_tasks_signal_id_fkey foreign key (signal_id) references public.signals (id) on delete set null;
  end if;
end $$;

-- ===== 3. replace the detaching trigger by one that only clears identifiers on close =====
drop trigger if exists removal_tasks_standalone on public.removal_tasks;
drop function if exists public.removal_tasks_standalone();
create or replace function public.removal_tasks_clear_identifiers() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not new.is_open then
    new.subject_city := null; new.subject_email_hash := null; -- a closed case keeps no identifiers
  end if;
  return new;
end $$;
drop trigger if exists removal_tasks_clear_identifiers on public.removal_tasks;
create trigger removal_tasks_clear_identifiers before insert or update on public.removal_tasks for each row execute function public.removal_tasks_clear_identifiers();

comment on column public.removal_tasks.subject_city       is 'MPC-11667d. City the listing is for: part of the minimum re-check identifiers kept on the case after its scan is purged. No name is stored. Cleared when the case closes. Needs privacy-owner agreement (MPC-11663) before anything writes it.';
comment on column public.removal_tasks.subject_email_hash is 'MPC-11667d. Lowercase SHA-256 hex of the lower-cased, trimmed email, never the address. Cleared when the case closes. Needs privacy-owner agreement (MPC-11663) before anything writes it.';

-- ===== 4. the purge guard: hold only before submission, only with an authorisation, never past 30 days after the scan is due for deletion =====
create or replace function public.mpt_scan_is_kept(p_scan public.scans) returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select p_scan.kept_at is not null
      or exists (select 1 from public.account_scans l where l.scans_id = p_scan.id)
      or exists (select 1 from public.accounts a where a.email = lower(p_scan.email_scanned))
      or (exists (select 1 from public.removal_tasks r join public.signals g on g.id = r.signal_id
                   where g.scan_id = p_scan.id and r.is_open
                     and r.state in ('queued', 'discovering', 'found', 'submitting', 'awaiting_email')
                     and exists (select 1 from public.removal_authorisations a
                                  where a.user_id = r.user_id and (a.case_id = r.case_id or a.case_id is null)))
          and (p_scan.delete_after is null or now() <= p_scan.delete_after + interval '30 days'));
$$;
