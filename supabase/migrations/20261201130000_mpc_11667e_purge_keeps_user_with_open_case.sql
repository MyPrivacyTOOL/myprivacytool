-- MPC-11667e: the free-record purge no longer deletes a user who still has an open removal case. DRAFT FOR OWNER REVIEW: not applied to production, and not to be applied until Chris says so. Idempotent.
--
-- Why: 20261201120000 (MPC-11667d, PR 1010) lets a removal case survive the purge of its scan (removal_tasks.signal_id is ON DELETE SET NULL). But mpt_purge_free_records also deletes
-- the user row of a free person whose last scan it just removed, and removal_tasks.user_id is ON DELETE CASCADE, so the case, its evidence and its authorisation went anyway. Account holders
-- were already safe (their scans are kept by the accounts clause of mpt_scan_is_kept). This adds the missing guard to BOTH places the function decides about users: the dry-run count and the
-- delete. A user is kept while any removal case of theirs is_open. A person whose cases are all closed (cancelled, blocked, subscription ended, superseded) is deleted as before.
--
-- The body below is production's (the baseline 20261127060000) with exactly two added lines, each `and not exists (select 1 from public.removal_tasks t where t.user_id = u.id and t.is_open)`.
-- Comments inside the body are not kept (the baseline strips them), which is why the test database's older copy differs from this one only in comments. Owner, EXECUTE grants and the
-- service_role-only access are unchanged by CREATE OR REPLACE.
--
-- Not changed here: a user kept by this guard keeps their user row (email) for as long as a case is open. That is the same retention question as decision 7 section 2.4 and needs the
-- same owner decision (see MPC-11667d, PR 1010). The leads rows of a kept user are untouched (the lead delete keys on the users it actually deleted).
-- KNOWN GAP, deliberately not built here: the purge finds users only through the scans it deletes, so once a kept user's case closes nothing re-visits their row, and it lingers (with the
-- email address) until some sweep deletes users that have no scan, no account and no open case. That sweep is part of the same owner decision and needs its own test and review.
--
-- ROLLBACK: put the function back to the 20261127060000 body (the same text without the two `t.is_open` lines).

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
       and not exists (select 1 from public.removal_tasks t where t.user_id = u.id and t.is_open);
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
       and not exists (select 1 from public.removal_tasks t where t.user_id = u.id and t.is_open)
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
