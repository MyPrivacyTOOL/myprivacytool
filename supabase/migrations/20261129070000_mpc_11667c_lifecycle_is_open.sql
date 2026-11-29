-- MPC-11667c (addendum to MPC-11667, carried by MPC-11671; decision 7, approved 2026-11-29): a removal case is OPEN while we are still responsible for it,
-- whatever its workflow state. ADDITIVE. Idempotent: applying it twice changes nothing and errors on nothing.
--
-- Why
--   20261129040000_mpc_11667_removal_engine_schema.sql defined "open" as state NOT IN ('removed','still_listed'). That released the scan from the purge the moment a
--   removal succeeded, which deleted the evidence the receipt is made of and the identifiers the monthly re-check needs. State says where the case is in the
--   workflow; is_open says whether we are still responsible for it. The re-check is exactly where the two diverge: removed -> recheck_due -> removed ...
--   That migration's comment (and the comment on removal_tasks.state) is superseded by this one. Its file is not edited: it is already applied on live.
--
-- What this adds
--   public.removal_tasks.is_open        boolean not null default true    existing rows are backfilled to true by the default
--   public.removal_tasks.closed_at      timestamptz
--   public.removal_tasks.closed_reason  text, one of: cancelled, blocked, subscription_ended, superseded
--   removal_tasks_closed_consistent     a case is closed only WITH a reason and a time, and open only WITHOUT them (so is_open = false is reachable through the four reasons only)
--   public.mpt_scan_is_kept(scans)      the removal clause now reads r.is_open instead of a list of state names. Same signature, same attributes, same first three clauses.
--
-- Not here: nothing sets is_open = false. The Worker's scheduler never writes these columns (workers/mpt-removal/lib/rows.js casePatchToRow does not carry them);
-- closing is a separate, explicit act (user cancels, no lawful automated route, subscription ended, case superseded) in workers/mpt-removal/lib/closure.js.
-- The state machine itself (which state may follow which) is Worker code; the CHECK on state names states, it does not order them.
--
-- ROLLBACK (loses only the closure data; every case is back to "open" meaning "state not removed / still_listed"):
--   create or replace function public.mpt_scan_is_kept(p_scan public.scans) returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $$
--     select p_scan.kept_at is not null
--         or exists (select 1 from public.account_scans l where l.scans_id = p_scan.id)
--         or exists (select 1 from public.accounts a where a.email = lower(p_scan.email_scanned))
--         or exists (select 1 from public.removal_tasks r join public.signals g on g.id = r.signal_id where g.scan_id = p_scan.id and r.state not in ('removed', 'still_listed'));
--   $$;
--   alter table public.removal_tasks drop constraint if exists removal_tasks_closed_consistent, drop constraint if exists removal_tasks_closed_reason_check,
--     drop column if exists is_open, drop column if exists closed_at, drop column if exists closed_reason;

-- ===== 1. removal_tasks: the three columns =====
-- "add column ... not null default true" backfills every existing row with is_open = true in one step. A re-run adds nothing and so touches no row.
alter table public.removal_tasks
  add column if not exists is_open       boolean     not null default true,
  add column if not exists closed_at     timestamptz,
  add column if not exists closed_reason text;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.removal_tasks'::regclass and conname = 'removal_tasks_closed_reason_check') then
    alter table public.removal_tasks add constraint removal_tasks_closed_reason_check
      check (closed_reason in ('cancelled', 'blocked', 'subscription_ended', 'superseded'));
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.removal_tasks'::regclass and conname = 'removal_tasks_closed_consistent') then
    alter table public.removal_tasks add constraint removal_tasks_closed_consistent
      check ((is_open and closed_reason is null and closed_at is null) or (not is_open and closed_reason is not null and closed_at is not null));
  end if;
end $$;

comment on column public.removal_tasks.is_open       is 'MPC-11667c. Are we still responsible for this case? An open case keeps its scan out of the purge, whatever its state: removed and still_listed are workflow states, not closure. False only for one of the four closed_reason values.';
comment on column public.removal_tasks.closed_at     is 'MPC-11667c. When the case was closed. NULL while is_open.';
comment on column public.removal_tasks.closed_reason is 'MPC-11667c. Why the case was closed: cancelled (the user cancelled), blocked (no lawful automated route exists), subscription_ended, superseded (replaced by another case). NULL while is_open. Never set by the scheduler.';
comment on column public.removal_tasks.state         is 'MPC-11667. Engine state: queued, discovering, found, submitting, awaiting_email, submitted, recheck_due, removed, still_listed, blocked, human_required. Where the case is in the workflow, NOT whether it is closed: that is is_open (MPC-11667c, which supersedes the earlier "Open = not removed / still_listed"). The older status column is the MPC-6677 manual flow and is not changed.';

-- ===== 2. the purge guard keys on responsibility, not on a state name =====
-- Supersedes the body from 20261129040000 section 4. The purge (mpt_purge_free_records, called by mpt_purge_expired_scans) and the countdown notices skip a scan for which
-- this is true. A scan with an open case, in ANY state (removed and still_listed included), is kept; a scan whose cases are all closed is not.
create or replace function public.mpt_scan_is_kept(p_scan public.scans) returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select p_scan.kept_at is not null
      or exists (select 1 from public.account_scans l where l.scans_id = p_scan.id)
      or exists (select 1 from public.accounts a where a.email = lower(p_scan.email_scanned))
      or exists (select 1 from public.removal_tasks r join public.signals g on g.id = r.signal_id
                  where g.scan_id = p_scan.id and r.is_open);
$$;
