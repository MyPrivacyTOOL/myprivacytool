-- MPC-11667f: an open removal case holds a free scan only if the person has SIGNED an authorisation that covers it. DRAFT FOR OWNER REVIEW: not applied to production, and not to be applied
-- until Chris says so. Idempotent.
--
-- Why: since decision 7 (20261129100000, and unchanged by 20261201100000) mpt_scan_is_kept holds a scan while ANY open removal case is linked to it, with no end. The free-scan promise
-- (the scan is deleted after N hours, 7 days by default) therefore breaks for anyone whose scan has a case row but who never asked for removal. The engine itself already treats a signed
-- authorisation as the precondition for anything done to a person (workers/mpt-removal/lib/consent.js: no authorisation, no search, nothing sent). This makes the retention rule agree with it:
-- the hold applies only when removal_authorisations has a row for the case's person that covers this case (case_id equal) or every case of theirs (case_id null).
--
-- What this changes, exactly: only the removal clause of mpt_scan_is_kept gains `and exists (authorisation)`. The first three reasons to keep a scan (kept_at, account_scans, accounts) are
-- untouched, so a scan an account keeps is still kept. Everything decision 7 says about an open case that HAS an authorisation is unchanged, including criterion 2 (a removed, open, linked case
-- still blocks the purge, however old the scan). There is deliberately NO time cap and NO state test: with removal_tasks.signal_id still ON DELETE CASCADE (20261201100000), releasing a scan
-- early would delete the open case with it, which decision 7 forbids.
--
-- Consequence to know about: a case with no authorisation no longer holds its scan, so the scan purges on its normal schedule and, through the cascade, the case row goes with it. A case that
-- exists before the person has signed anything is not a removal request yet, and it does not outlive the free-scan promise.
--
-- ROLLBACK: put mpt_scan_is_kept back to the 20261129100000 body (the same text without the inner `and exists (select 1 from public.removal_authorisations ...)` condition).

create or replace function public.mpt_scan_is_kept(p_scan public.scans) returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select p_scan.kept_at is not null
      or exists (select 1 from public.account_scans l where l.scans_id = p_scan.id)
      or exists (select 1 from public.accounts a where a.email = lower(p_scan.email_scanned))
      or exists (select 1 from public.removal_tasks r join public.signals g on g.id = r.signal_id
                  where g.scan_id = p_scan.id and r.is_open
                    and exists (select 1 from public.removal_authorisations au
                                 where au.user_id = r.user_id and (au.case_id = r.case_id or au.case_id is null)));
$$;
