-- MPC-11667g: (1) the free-record purge no longer deletes a user who still has an open removal case; (2) a sweep deletes users whose removal cases are ALL closed, once nothing else holds them.
-- DRAFT FOR OWNER REVIEW: not applied to production, and not to be applied until Chris says so. This is a DATA-DELETION path (a held category): it needs the owner's explicit go-ahead to merge and
-- again to apply, and nothing here schedules it. Idempotent.
--
-- (1) Why: PR 1007 lets an open case outlive its scan (a trigger detaches a submitted case that holds its identifiers). But mpt_purge_free_records also deletes the user row of a free person whose
--     last scan it just removed, and removal_tasks.user_id is ON DELETE CASCADE, so the case, its evidence and the signed authorisation went with the user (1007 states this limit itself). The guard
--     is added in BOTH places the function decides about users (the dry-run count and the delete): a user is kept while any removal case of theirs is_open. The body is production's (the baseline
--     20261127060000) with exactly two added lines; the test database's older copy differs from it only in comments. Owner, grants and service_role-only access are unchanged by CREATE OR REPLACE.
--
-- (2) Why: a user kept by (1) is never revisited: the purge finds users only through the scans it deletes. So when their case closes, their row (with the email address) lingers. The sweep fixes that
--     and ONLY that: mpt_sweep_closed_case_users() considers a user only if they have at least one removal case, every one of those cases is closed (is_open = false) and was closed more than
--     p_grace ago (default 30 days), they own no scan, and no account carries their email. A user with NO removal case is never touched, so the sweep cannot reach newsletter or funnel users.
--     It erases the person's ledger record exactly as the purge does (same identifiers: email hash, user id, lead ids), deletes the user (the cases, evidence rows and authorisations go with it by
--     cascade) and the leads of that user, and logs one row in free_record_deletion_log (kind purge or purge_dry_run, the note says it was the sweep: the table's kind check is not changed).
--     Safe by default: p_dry_run defaults to TRUE; at most 500 users per run; service_role only; not scheduled. The R2 objects of the deleted cases are not removed by the database: the evidence
--     reconciler (MPC-11666 follow-up, PR 1022) does that.
--
-- Not decided here: the grace period (30 days is a placeholder for the retention period Chris/legal still has to state for closed cases, MPC-11663); whether to schedule the sweep (a production switch).
--
-- ROLLBACK: drop function if exists public.mpt_sweep_closed_case_users(boolean, interval); and put mpt_purge_free_records back to the 20261127060000 body (the same text without the two `t.is_open` lines).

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


create or replace function public.mpt_sweep_closed_case_users(p_dry_run boolean default true, p_grace interval default interval '30 days') returns jsonb
    language plpgsql security definer
    set search_path to 'public', 'extensions', 'pg_temp'
    as $$
declare
  users_ uuid[]; emails text[]; hashes text[]; lp uuid[] := '{}'; p uuid; n_users int := 0; n_leads int := 0; n_ledger int := 0;
begin
  if p_grace is null or p_grace < interval '1 day' then raise exception 'mpt_sweep_closed_case_users: grace must be at least one day'; end if;

  select coalesce(array_agg(x.id), '{}'), coalesce(array_agg(distinct x.em), '{}') into users_, emails
    from (select u.id, lower(u.email) as em
            from public.users u
           where exists (select 1 from public.removal_tasks t where t.user_id = u.id)
             and not exists (select 1 from public.removal_tasks t where t.user_id = u.id and (t.is_open or t.closed_at is null or t.closed_at > now() - p_grace))
             and not exists (select 1 from public.scans s where s.user_id = u.id)
             and not exists (select 1 from public.accounts a where a.email = lower(u.email))
           order by u.id
           limit 500) x;

  if p_dry_run then
    n_users := cardinality(users_);
    insert into public.free_record_deletion_log (kind, scans_deleted, web_scans_deleted, users_deleted, note)
      values ('purge_dry_run', 0, 0, n_users, format('sweep of users whose removal cases are all closed (MPC-11667g), grace %s', p_grace));
    return jsonb_build_object('dry_run', true, 'users', n_users, 'ran_at', now());
  end if;
  if cardinality(users_) = 0 then return jsonb_build_object('dry_run', false, 'users', 0, 'leads', 0, 'ledger_persons', 0, 'ran_at', now()); end if;

  if to_regprocedure('ledger.erase_person(uuid)') is not null then
    select coalesce(array_agg(distinct encode(digest(e, 'sha256'), 'hex')), '{}') into hashes from unnest(emails) e;
    select coalesce(array_agg(distinct ledger.root_person(pi.person_id)), '{}') into lp
      from ledger.person_identifier pi
     where (pi.id_type = 'email_hash' and pi.id_value = any(hashes))
        or (pi.id_type = 'user_id' and pi.id_value in (select u.id::text from public.users u where u.id = any(users_)))
        or (pi.id_type = 'lead_id' and pi.id_value in (select l.id::text from public.leads l where l.user_id = any(users_)));
  end if;

  -- re-check every condition in the delete itself: nothing may have changed since the list above was read
  with gone as (
    delete from public.users u where u.id = any(users_)
       and not exists (select 1 from public.removal_tasks t where t.user_id = u.id and (t.is_open or t.closed_at is null or t.closed_at > now() - p_grace))
       and not exists (select 1 from public.scans s where s.user_id = u.id)
       and not exists (select 1 from public.accounts a where a.email = lower(u.email))
    returning u.id)
  select count(*), coalesce(array_agg(id), '{}') into n_users, users_ from gone;
  delete from public.leads l where l.user_id = any(users_) or (l.user_id is null and lower(l.email) = any(emails)
       and not exists (select 1 from public.accounts a where a.email = lower(l.email)) and not exists (select 1 from public.scans s3 where lower(s3.email_scanned) = lower(l.email)));
  get diagnostics n_leads = row_count;
  foreach p in array lp loop perform ledger.erase_person(p); n_ledger := n_ledger + 1; end loop;

  insert into public.free_record_deletion_log (kind, scans_deleted, web_scans_deleted, users_deleted, leads_deleted, ledger_persons, note)
    values ('purge', 0, 0, n_users, n_leads, n_ledger, format('sweep of users whose removal cases are all closed (MPC-11667g), grace %s', p_grace));
  return jsonb_build_object('dry_run', false, 'users', n_users, 'leads', n_leads, 'ledger_persons', n_ledger, 'ran_at', now());
end $$;

revoke all on function public.mpt_sweep_closed_case_users(boolean, interval) from public, anon, authenticated;
grant execute on function public.mpt_sweep_closed_case_users(boolean, interval) to service_role;
comment on function public.mpt_sweep_closed_case_users(boolean, interval) is 'MPC-11667g. Deletes free users whose removal cases are ALL closed for longer than p_grace and who own no scan and no account; never a user with no case. Dry run by default, at most 500 per run, service_role only, not scheduled. Erases the ledger record like mpt_purge_free_records.';
