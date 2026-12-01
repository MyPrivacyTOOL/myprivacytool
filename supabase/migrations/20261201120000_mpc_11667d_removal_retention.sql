-- MPC-11667d: removal retention. DRAFT FOR OWNER REVIEW: not applied to production, and not to be applied until Chris says so. Idempotent.
--
-- Why: decision 7 (approved 2026-11-29) contradicts itself. Section 2.1 holds a scan for as long as a case is open (what 20261129100000 built, with no end), while
-- section 2.4 says a scan must not be kept indefinitely and should purge once the case reaches `submitted`. And removal_tasks.signal_id is ON DELETE CASCADE from
-- signals (and so from scans), so purging a scan today deletes the case, its evidence and the identifiers the monthly re-check needs. This resolves it:
--
--   1. mpt_scan_is_kept holds a scan for a removal case only while the case is open AND before `submitted` (queued, discovering, found, submitting, awaiting_email)
--      AND a signed removal_authorisations row covers the case, and never longer than 30 days past the scan's own deletion time (the MPC-8659 precedent, 2026-10-27).
--      The three older reasons (kept_at, account_scans, accounts) are unchanged, so a scan an account keeps is still kept.
--   2. removal_tasks.signal_id becomes nullable and its foreign key ON DELETE SET NULL, so the case, its evidence and its events survive the purge of the scan.
--      (user_id stays ON DELETE CASCADE: erasing a person still erases their cases.)
--   3. The minimum re-check identifiers live on the case: subject_city and email_hash (listing_url already exists). The person's NAME is deliberately not stored.
--      Both are nullable and nothing writes them yet. They need the privacy owner's agreement (MPC-11663) before anything does.
--
-- Not changed here, for the owner to decide:
--   - mpt_purge_free_records can still delete a free user's row (and so cascade their cases) when no scan or account remains for them. Account holders are already
--     protected by the existing accounts clause. Making the user-row guard aware of open cases means editing the purge itself, which is a deletion path.
--   - When the 30-day cap lapses the hold ends silently; moving the case to human_required is Worker work, not SQL.
--
-- ROLLBACK (no data depends on it yet):
--   alter table public.removal_tasks drop constraint if exists removal_tasks_subject_city_check, drop constraint if exists removal_tasks_email_hash_check,
--     drop column if exists subject_city, drop column if exists email_hash;
--   -- the foreign key: only after deleting or re-linking any row whose signal_id is NULL:
--   --   alter table public.removal_tasks drop constraint removal_tasks_signal_id_fkey, alter column signal_id set not null,
--   --     add constraint removal_tasks_signal_id_fkey foreign key (signal_id) references public.signals(id) on delete cascade;
--   -- and put mpt_scan_is_kept back to the 20261129100000 body (the last clause: ... where g.scan_id = p_scan.id and r.is_open).

-- ===== 1. the case survives the purge of its scan =====
alter table public.removal_tasks alter column signal_id drop not null;
do $$
begin
  if (select confdeltype from pg_constraint where conrelid = 'public.removal_tasks'::regclass and conname = 'removal_tasks_signal_id_fkey') is distinct from 'n' then
    alter table public.removal_tasks drop constraint if exists removal_tasks_signal_id_fkey;
    alter table public.removal_tasks add constraint removal_tasks_signal_id_fkey foreign key (signal_id) references public.signals (id) on delete set null;
  end if;
end $$;

-- ===== 2. the minimum re-check identifiers on the case (no name) =====
alter table public.removal_tasks
  add column if not exists subject_city text,
  add column if not exists email_hash   text;
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.removal_tasks'::regclass and conname = 'removal_tasks_subject_city_check') then
    alter table public.removal_tasks add constraint removal_tasks_subject_city_check check (subject_city is null or char_length(subject_city) between 1 and 100);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.removal_tasks'::regclass and conname = 'removal_tasks_email_hash_check') then
    alter table public.removal_tasks add constraint removal_tasks_email_hash_check check (email_hash is null or email_hash ~ '^[0-9a-f]{64}$');
  end if;
end $$;
comment on column public.removal_tasks.subject_city is 'MPC-11667d. City the listing is for: part of the minimum re-check identifiers kept on the case after its scan is purged. No name is stored. Needs privacy-owner agreement (MPC-11663) before anything writes it.';
comment on column public.removal_tasks.email_hash is 'MPC-11667d. SHA-256 (hex) of the lower-cased address the removal was requested for. Never the address. Needs privacy-owner agreement (MPC-11663) before anything writes it.';

-- ===== 3. the purge guard: hold only before submission, only with an authorisation, never past 30 days after the scan is due for deletion =====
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
