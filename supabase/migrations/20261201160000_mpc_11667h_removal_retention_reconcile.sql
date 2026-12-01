-- MPC-11667h: ONE retention rule for removal cases, replacing the competing ones in PRs 1007, 1019, 1024 and 1021. Owner decision recorded 2026-12-01 21:55 HKT: NO NAME.
-- DRAFT FOR OWNER REVIEW: NOT applied to production. Do not apply before the privacy sign-off (MPC-11663, item 3) and a dry run shown to the owner. Idempotent.
--
-- Starting point. Production has 20261201100000 (PR 1007): removal_tasks.subject_name / subject_city / subject_email_hash, a trigger removal_tasks_standalone, signal_id
-- nullable with ON DELETE CASCADE. It does NOT yet have 20261201140000 (PR 1019) or 20261201150000 (PR 1024); a deploy would apply those two and then this file, in order.
--
-- The rule
--   1. No name on a case. subject_name is dropped; the drop RAISES if any row holds a name (nothing is silently destroyed).   (decision; PR 1021)
--   2. A case survives the purge of its scan: signal_id is ON DELETE SET NULL. user_id stays ON DELETE CASCADE.             (PR 1021)
--   3. A closed case keeps no city and no email hash.                                                                       (decision; PR 1021)
--   4. A case holds its scan only while open AND before `submitted` AND covered by a signed authorisation AND at most
--      30 days past the scan's delete_after.                                                       (authorisation: PR 1019; state and cap: PR 1021)
--   5. The free-record purge keeps a user only for an open case COVERED BY A SIGNED AUTHORISATION.        (PR 1024, narrowed here: see below)
--   Unchanged: kept_at / account_scans / accounts keep a scan; mpt_delete_account deletes the user's cases (PR 1007); mpt_sweep_closed_case_users and its
--   30-day grace (PR 1024).
--
-- Why 5 is narrower than PR 1024. 1024 kept the user for ANY open case; on main that was harmless for an unauthorised case, because the case went with its scan
-- (CASCADE) before the user was looked at. With rule 2 the case survives, so "any open case" would keep an unauthorised person's row, email address and case with no end.
-- That breaks the free-scan deletion promise PR 1019 protected ("a case that exists before the person has signed anything is not a removal request yet, and it does not
-- outlive the free-scan promise"). This choice is NOT in the recorded decision: the owner should confirm it.
--
-- Consequences to read before applying
--   - With no stored name, NO re-check can recognise the person (personFromCase is null for every case, linked or not): each comes back `unknown`, and after three in a row
--     the case goes to human_required. Discovery from a case's own identifiers (workers/mpt-removal/lib/discoveryCase.js) is refused for the same reason.
--   - Decision 7 criterion 2 ("a removed case with is_open = true still blocks the purge") no longer holds.
--   - When the 30-day cap lapses the hold ends silently; moving the case to human_required is Worker work.
--   - A user whose cases are all closed is still purged, with those cases, as soon as their last scan goes: that can be before the sweep's 30 days (as in PR 1024).
--   - A user kept for another reason (an account, another scan) keeps an unauthorised open case after its scan is purged.
--   - The 24h / 4h deletion-countdown notices use mpt_scan_is_kept, so a held scan gets no countdown.
--
-- ROLLBACK (only meaningful once applied):
--   drop trigger if exists removal_tasks_clear_identifiers on public.removal_tasks;  drop function if exists public.removal_tasks_clear_identifiers();
--   -- put mpt_scan_is_kept back to the 20261201140000 body and mpt_purge_free_records back to the 20261201150000 body;
--   -- re-run 20261201100000 (re-adds subject_name, empty, and its trigger);
--   -- the foreign key, only after deleting or re-linking every row whose signal_id is NULL:
--   --   alter table public.removal_tasks drop constraint removal_tasks_signal_id_fkey,
--   --     add constraint removal_tasks_signal_id_fkey foreign key (signal_id) references public.signals(id) on delete cascade;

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

comment on column public.removal_tasks.subject_city       is 'MPC-11667h. City the listing is for: part of the minimum re-check identifiers kept on the case after its scan is purged. No name is stored. Cleared when the case closes. Needs privacy-owner agreement (MPC-11663) before anything writes it.';
comment on column public.removal_tasks.subject_email_hash is 'MPC-11667h. Lowercase SHA-256 hex of the lower-cased, trimmed email, never the address. Cleared when the case closes. Needs privacy-owner agreement (MPC-11663) before anything writes it.';

-- ===== 4. the scan hold: only before submission, only with an authorisation, never past 30 days after the scan is due for deletion =====
create or replace function public.mpt_scan_is_kept(p_scan public.scans) returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select p_scan.kept_at is not null
      or exists (select 1 from public.account_scans l where l.scans_id = p_scan.id)
      or exists (select 1 from public.accounts a where a.email = lower(p_scan.email_scanned))
      or (exists (select 1 from public.removal_tasks r join public.signals g on g.id = r.signal_id
                   where g.scan_id = p_scan.id and r.is_open
                     and r.state in ('queued', 'discovering', 'found', 'submitting', 'awaiting_email')
                     and exists (select 1 from public.removal_authorisations au
                                  where au.user_id = r.user_id and (au.case_id = r.case_id or au.case_id is null)))
          and (p_scan.delete_after is null or now() <= p_scan.delete_after + interval '30 days'));
$$;

-- ===== 5. the free-record purge keeps a user only for an open case with a signed authorisation =====
-- The body is 20261201150000's, with the authorisation condition added to its two open-case guards (the dry-run count and the delete). Nothing else differs.
-- Owner and grants are unchanged by CREATE OR REPLACE.
create or replace function public.mpt_purge_free_records(p_dry_run boolean default false, p_overdue interval default '00:00:00'::interval) returns jsonb
    language plpgsql security definer
    set search_path to 'public', 'extensions', 'pg_temp'
    as $$
declare
  ids uuid[]; webs uuid[]; users_ uuid[]; emails text[]; lp uuid[] := '{}'; p uuid;
  n_scans int := 0; n_web int := 0; n_users int := 0; n_leads int := 0; n_ledger int := 0; hashes text[];
begin
  select coalesce(array_agg(s.id), '{}'), coalesce(array_agg(distinct lower(s.email_scanned)), '{}'), coalesce(array_agg(distinct s.user_id) filter (where s.user_id is not null), '{}')
    into ids, emails, users_
    from public.scans s
   where s.delete_after is not null and s.delete_after <= now() - p_overdue and not public.mpt_scan_is_kept(s);
  select coalesce(array_agg(distinct c.web_scan_id), '{}') into webs from public.web_scan_contacts c where c.channel = 'email' and c.contact_id = any(ids);

  if p_dry_run then
    n_scans := cardinality(ids); n_web := cardinality(webs);
    select count(*) into n_users from public.users u where u.id = any(users_)
       and not exists (select 1 from public.scans s2 where s2.user_id = u.id and not (s2.id = any(ids)))
       and not exists (select 1 from public.accounts a where a.email = lower(u.email))
       and not exists (select 1 from public.removal_tasks t where t.user_id = u.id and t.is_open
                        and exists (select 1 from public.removal_authorisations au where au.user_id = t.user_id and (au.case_id = t.case_id or au.case_id is null)));
    insert into public.free_record_deletion_log (kind, scans_deleted, web_scans_deleted, users_deleted, note) values ('purge_dry_run', n_scans, n_web, n_users, format('N from consent, default %s', (select n_hours from public.free_record_policy where id)));
    return jsonb_build_object('dry_run', true, 'scans', n_scans, 'web_scans', n_web, 'users', n_users, 'ran_at', now());
  end if;
  if cardinality(ids) = 0 then return jsonb_build_object('dry_run', false, 'scans', 0, 'web_scans', 0, 'users', 0, 'leads', 0, 'ledger_persons', 0, 'notify', '[]'::jsonb, 'ran_at', now()); end if;

  perform public.mpt_aggregate_before_delete(webs);

  if to_regprocedure('ledger.erase_person(uuid)') is not null then
    select coalesce(array_agg(distinct encode(digest(e, 'sha256'), 'hex')), '{}') into hashes from unnest(emails) e;
    select coalesce(array_agg(distinct ledger.root_person(pi.person_id)), '{}') into lp
      from ledger.person_identifier pi
     where (pi.id_type = 'email_hash' and pi.id_value = any(hashes))
        or (pi.id_type = 'user_id' and pi.id_value in (select u.id::text from public.users u where u.id = any(users_)))
        or (pi.id_type = 'lead_id' and pi.id_value in (select l.id::text from public.leads l where l.user_id = any(users_)))
        or (pi.id_type = 'scan_id' and pi.id_value in (select unnest(ids)::text))
        or (pi.id_type = 'web_scan_id' and pi.id_value in (select unnest(webs)::text));
  end if;

  delete from public.web_scans where id = any(webs);                       get diagnostics n_web = row_count;
  delete from public.scans where id = any(ids);                            get diagnostics n_scans = row_count;
  with gone as (
    delete from public.users u where u.id = any(users_)
       and not exists (select 1 from public.scans s2 where s2.user_id = u.id)
       and not exists (select 1 from public.accounts a where a.email = lower(u.email))
       and not exists (select 1 from public.removal_tasks t where t.user_id = u.id and t.is_open
                        and exists (select 1 from public.removal_authorisations au where au.user_id = t.user_id and (au.case_id = t.case_id or au.case_id is null)))
    returning u.id)
  select count(*), coalesce(array_agg(id), '{}') into n_users, users_ from gone;
  delete from public.leads l where l.user_id = any(users_) or (l.user_id is null and lower(l.email) = any(emails)
       and not exists (select 1 from public.accounts a where a.email = lower(l.email)) and not exists (select 1 from public.scans s3 where lower(s3.email_scanned) = lower(l.email)));
  get diagnostics n_leads = row_count;
  foreach p in array lp loop perform ledger.erase_person(p); n_ledger := n_ledger + 1; end loop;

  insert into public.free_record_deletion_log (kind, scans_deleted, web_scans_deleted, users_deleted, leads_deleted, ledger_persons, note)
  values ('purge', n_scans, n_web, n_users, n_leads, n_ledger, format('overdue >= %s', p_overdue));
  return jsonb_build_object('dry_run', false, 'scans', n_scans, 'web_scans', n_web, 'users', n_users, 'leads', n_leads, 'ledger_persons', n_ledger,
                            'notify', to_jsonb(emails), 'ran_at', now());
end $$;
