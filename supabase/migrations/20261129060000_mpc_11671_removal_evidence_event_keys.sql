-- MPC-11671: make the MPC-11667 removal tables able to hold what the re-check run writes. ADDITIVE and idempotent (applies twice cleanly).
--
-- Why: the merged schema (20261129040000) has removal_evidence.r2_key and sha256 NOT NULL and no reason column, so the evidence row a check must write while
-- R2 is not provisioned (MPC-11666) or when a capture fails ("r2_key null plus a reason code, never silently dropped") cannot be inserted. It also has no key
-- that makes "one event per case per check" and "one evidence row per capture" true when a run is repeated or resumed after a crash.
--
--   public.removal_evidence  + check_index, phase ('before' | 'after'), missing_reason; r2_key and sha256 become nullable;
--                            a row must be stored (r2_key) OR say why not (missing_reason); unique (case_id, check_index, phase, kind) so a re-run
--                            inserts nothing twice. `kind` stays the artifact: screenshot, page_copy, html.
--   public.removal_events    + check_index; unique (case_id, check_index) so a repeated check writes no second event (INSERT ... ON CONFLICT DO NOTHING).
--                            Still append only: the triggers and grants are untouched. verdict goes in `outcome`, the signals in `reason_code`.
--
-- Nothing is removed or renamed, no existing row changes, no grant changes. Existing rows keep check_index NULL and are outside both unique indexes.
-- NOT changed here, for the owner to decide: "open" for the scan purge is still state NOT IN ('removed','still_listed') (see mpt_scan_is_kept), although
-- the re-check run keeps checking a still_listed case.
--
-- Rollback (nothing depends on these yet):
--   drop index if exists public.removal_evidence_capture_key, public.removal_events_case_check_key;
--   alter table public.removal_evidence drop constraint if exists removal_evidence_stored_or_reason_check, drop constraint if exists removal_evidence_phase_check,
--     drop constraint if exists removal_evidence_check_index_check, drop constraint if exists removal_evidence_missing_reason_check,
--     drop column if exists check_index, drop column if exists phase, drop column if exists missing_reason;
--   -- put NOT NULL back on r2_key and sha256 only after deleting any row where they are NULL.
--   alter table public.removal_events drop constraint if exists removal_events_check_index_check, drop column if exists check_index;

alter table public.removal_evidence
  add column if not exists check_index    integer,
  add column if not exists phase          text,
  add column if not exists missing_reason text;
alter table public.removal_evidence alter column r2_key drop not null;
alter table public.removal_evidence alter column sha256 drop not null;   -- the existing format check still applies to any value that is present

alter table public.removal_events add column if not exists check_index integer;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.removal_evidence'::regclass and conname = 'removal_evidence_phase_check') then
    alter table public.removal_evidence add constraint removal_evidence_phase_check check (phase is null or phase in ('before', 'after'));
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.removal_evidence'::regclass and conname = 'removal_evidence_check_index_check') then
    alter table public.removal_evidence add constraint removal_evidence_check_index_check check (check_index is null or check_index >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.removal_evidence'::regclass and conname = 'removal_evidence_missing_reason_check') then
    alter table public.removal_evidence add constraint removal_evidence_missing_reason_check check (missing_reason is null or char_length(missing_reason) between 1 and 40);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.removal_evidence'::regclass and conname = 'removal_evidence_stored_or_reason_check') then
    alter table public.removal_evidence add constraint removal_evidence_stored_or_reason_check check (r2_key is not null or missing_reason is not null);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.removal_events'::regclass and conname = 'removal_events_check_index_check') then
    alter table public.removal_events add constraint removal_events_check_index_check check (check_index is null or check_index >= 1);
  end if;
end $$;

create unique index if not exists removal_evidence_capture_key on public.removal_evidence (case_id, check_index, phase, kind) where check_index is not null;
create unique index if not exists removal_events_case_check_key on public.removal_events (case_id, check_index) where check_index is not null;

comment on column public.removal_evidence.missing_reason is 'MPC-11671. Why this row has no stored copy (r2_key NULL): r2_not_provisioned, r2_write_failed or capture_failed. A code, never free text.';
comment on column public.removal_evidence.phase is 'MPC-11671. before = taken before the request was sent; after = taken at a re-check (check_index says which).';
comment on column public.removal_events.check_index is 'MPC-11671. 1 for the first re-check, 2 for the next. Unique per case, so a repeated check writes no second event.';
