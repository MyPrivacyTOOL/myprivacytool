-- MPC-11667c (F4, parent MPC-9821): make the three removal PRs one spine. ADDITIVE, idempotent (applying it twice changes nothing and errors on nothing).
--
-- Why: PR 968 (schema), PR 969 (recipe engine) and PR 970 (re-check + receipt) were written without sight of each other. The merged result contradicts itself in four places;
-- the first migration (20261129040000) is already on live, so none of this can be an edit to it. This is a new migration on top of 040000, 060000 (grants) and 060000 (event keys).
--
--  1. Check outcomes are listed | removed | unknown (the recipe contract, PR 969). removal_events.outcome was free text (<= 40 characters), so nothing stopped a row saying
--     anything. It is now constrained to exactly those three, and every re-check event (check_index set) must carry one. `unknown` is a re-checkable outcome, not an error.
--     It is an OUTCOME, not a case state: removal_tasks.state keeps its eleven states (an unknown re-check leaves the case in recheck_due), so state.js STATES, the state
--     CHECK from 040000 and this vocabulary stay the same list. A failed, empty, blocked or timed-out check is `unknown` and can never produce `removed`.
--  2. `removed` needs two independent signals. A `removed` event now carries outcome = 'removed' AND reason_code = 'page_content+search_result' (the two signals, sorted, joined
--     with '+', exactly as workers/mpt-removal/lib/rows.js writes them) or the insert is refused. `billable` is that same fact as a stored column: only a two-signal `removed`
--     is billable. One signal is `unknown`. Billing is not built; this makes it expressible. Read `removal_events.billable`, never removal_tasks.state, which is a cache.
--  3. A receipt must be rebuildable from removal_events + removal_evidence and nothing else. The log could not name its evidence, its recipe or the page it looked at:
--       removal_events.evidence_ids  uuid[]  the removal_evidence rows this event was decided on (written after them, so the event never points at evidence that was not stored)
--       removal_events.recipe_id     text    the recipe (a code such as 'spokeo'; recipe_version was already there)
--       removal_evidence.source_url  text    the one page URL that was fetched for that capture
--     The listing URL lives on the evidence row, not on the event: the log is deliberately anonymous and outlives an erased case, evidence is deleted with the case.
--     evidence_ids is a reference, not a foreign key, for the same reason: erasing a case deletes its evidence and leaves the anonymous log.
--  4. Retention. 968 holds a scan for as long as any case is open, with no end for `blocked` and `human_required`, which only a person can close. Capped here, see section 4.
--
-- Not changed here, for the owner: `still_listed` is still "closed" for the purge although the re-check run keeps checking it (see 20261129060000_mpc_11671 header);
-- (the duplicate 20261129060000 versions were fixed by PR 976 and PR 981, which renamed the grants file to ...061000 and the event-keys file to ...090000).
-- ORDER: this file must sort AFTER 20261129090000_mpc_11671_removal_evidence_event_keys.sql: it uses removal_events.check_index, which that file adds. spine.test.mjs checks it.

-- ===== 1 + 2. removal_events: columns, then constraints =====
alter table public.removal_events
  add column if not exists recipe_id    text,
  add column if not exists evidence_ids uuid[] not null default '{}';
-- 'billable' = a two-signal removed event, nothing else. coalesce: a NULL outcome is not billable, it is false.
alter table public.removal_events
  add column if not exists billable boolean generated always as
    (coalesce(to_state = 'removed' and outcome = 'removed' and reason_code = 'page_content+search_result', false)) stored;
alter table public.removal_evidence add column if not exists source_url text;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.removal_events'::regclass and conname = 'removal_events_outcome_vocabulary_check') then
    -- NOT removal_events_outcome_check: that name is already taken by 040000's own length check (<= 40), which stays.
    alter table public.removal_events add constraint removal_events_outcome_vocabulary_check check (outcome is null or outcome in ('listed', 'removed', 'unknown'));
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.removal_events'::regclass and conname = 'removal_events_check_needs_outcome_check') then
    alter table public.removal_events add constraint removal_events_check_needs_outcome_check check (check_index is null or outcome is not null);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.removal_events'::regclass and conname = 'removal_events_removed_needs_two_signals_check') then
    alter table public.removal_events add constraint removal_events_removed_needs_two_signals_check check (to_state <> 'removed' or billable);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.removal_events'::regclass and conname = 'removal_events_recipe_id_check') then
    alter table public.removal_events add constraint removal_events_recipe_id_check check (recipe_id is null or recipe_id ~ '^[a-z0-9][a-z0-9_-]{0,39}$');
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.removal_events'::regclass and conname = 'removal_events_evidence_ids_check') then
    alter table public.removal_events add constraint removal_events_evidence_ids_check check (cardinality(evidence_ids) <= 20);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.removal_evidence'::regclass and conname = 'removal_evidence_source_url_check') then
    alter table public.removal_evidence add constraint removal_evidence_source_url_check check (source_url is null or (char_length(source_url) <= 2048 and source_url ~ '^https?://'));
  end if;
end $$;

comment on column public.removal_events.outcome      is 'MPC-11667c. Check outcome: listed | removed | unknown (NULL for a state change that is not a check). unknown = failed, empty, blocked or timed-out check: re-check later, never removed.';
comment on column public.removal_events.billable     is 'MPC-11667c. TRUE only for a removed event that names both independent signals (page_content+search_result). One signal is unknown. The only thing billing may count.';
comment on column public.removal_events.recipe_id    is 'MPC-11667c. Recipe that ran the check (a code, with recipe_version).';
comment on column public.removal_events.evidence_ids is 'MPC-11667c. removal_evidence ids this event was decided on. A reference, not a foreign key: the log outlives an erased case, the evidence does not.';
comment on column public.removal_evidence.source_url is 'MPC-11667c. The one page URL fetched for this capture. Deleted with the case; never copied into removal_events.';

-- ===== 4. Retention: an open case holds its scan, but blocked and human_required only for 30 days past the scan's own deletion date =====
-- 20261129040000 made every open case hold its scan with no end. `blocked` (the broker needs a CAPTCHA, login or ID check, which we never bypass) and `human_required` (a person must act)
-- are the two states the engine cannot move on its own, so a case nobody picks up would keep a person's email address and scan indefinitely. Every other open state is driven by the engine
-- and keeps the hold. Cap = scans.delete_after + 30 days: four weeks for a person to act after the scan's own 7-day deadline, long enough to cover the T+30 re-check window a
-- submitted request is judged on, short enough that "we keep it until someone closes the case" is never true. After the cap the scan is purged and the case, its evidence rows and its
-- authorisation go with it (the anonymous removal_events log stays); the R2 objects are deleted by the job that deletes a case (MPC-11666). Owner decision: change the interval below.
-- Effect to know about: the 24h / 4h countdown notices skip a kept scan (same function), so a scan held by a blocked / human_required case gets no countdown before the capped purge.
create or replace function public.mpt_scan_is_kept(p_scan public.scans) returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select p_scan.kept_at is not null
      or exists (select 1 from public.account_scans l where l.scans_id = p_scan.id)
      or exists (select 1 from public.accounts a where a.email = lower(p_scan.email_scanned))
      or exists (select 1 from public.removal_tasks r join public.signals g on g.id = r.signal_id
                  where g.scan_id = p_scan.id
                    and (r.state not in ('removed', 'still_listed', 'blocked', 'human_required')
                         or (r.state in ('blocked', 'human_required') and now() < coalesce(p_scan.delete_after, now()) + interval '30 days')));
$$;

-- ROLLBACK (data in the new columns is lost; nothing else depends on them yet):
--   alter table public.removal_events
--     drop constraint if exists removal_events_outcome_vocabulary_check, drop constraint if exists removal_events_check_needs_outcome_check,
--     drop constraint if exists removal_events_removed_needs_two_signals_check, drop constraint if exists removal_events_recipe_id_check,
--     drop constraint if exists removal_events_evidence_ids_check;
--   alter table public.removal_events drop column if exists billable, drop column if exists recipe_id, drop column if exists evidence_ids;
--   alter table public.removal_evidence drop constraint if exists removal_evidence_source_url_check, drop column if exists source_url;
--   -- and put mpt_scan_is_kept back to the 20261129040000 body: the same four clauses with the last one being
--   --   exists (select 1 from public.removal_tasks r join public.signals g on g.id = r.signal_id where g.scan_id = p_scan.id and r.state not in ('removed', 'still_listed'))
