-- MPC-11667 (child of MPC-9821, feature F4): removal engine schema. ADDITIVE ONLY. Idempotent: applying it twice changes nothing and errors on nothing.
--
-- What this adds
--   public.removal_tasks   8 new columns (case_id, listing_url, recipe_id, recipe_version, state, next_check_at, attempts, last_error)
--                          + a CHECK on state + indexes. The six MPC-6677 columns (status, manual_confirmation, ...) and every existing constraint are untouched.
--   public.removal_evidence, public.removal_events, public.removal_authorisations   (RLS forced, service_role only)
--   public.mpt_scan_is_kept(scans)   one extra "or exists" clause so a scan with an OPEN removal case is not purged (see section 4).
--
-- Not in this migration: no Worker binding. MPC-11666 provisions R2 and the queue; the Worker code will refer to them as EVIDENCE (R2 bucket)
-- and REMOVAL_QUEUE (queue). Nothing here names or needs either. r2_key below is just text.
--
-- States (one case moves through them; every move is one row in removal_events):
--   queued          waiting for the engine
--   discovering     looking for the person's listing on the broker
--   found           a listing was found and verified (listing_url set)
--   submitting      the opt-out is being submitted
--   awaiting_email  the broker sent a confirmation email we must act on
--   submitted       the opt-out went in; waiting out the broker's processing time
--   recheck_due     time to look at the listing again (next_check_at has passed)
--   removed         re-check shows the listing gone                      (closed)
--   still_listed    re-check shows the listing still there               (closed)
--   blocked         the broker needs a CAPTCHA / login / ID check; never bypassed. A published fact. (open)
--   human_required  a person must act                                    (open)
-- "Open" = state NOT IN ('removed', 'still_listed').
--
-- ROLLBACK (data in the new tables and columns is lost; nothing else depends on them):
--   drop table if exists public.removal_authorisations, public.removal_events, public.removal_evidence;
--   alter table public.removal_tasks
--     drop constraint if exists removal_tasks_state_check, drop constraint if exists removal_tasks_attempts_check,
--     drop constraint if exists removal_tasks_recipe_version_check, drop constraint if exists removal_tasks_case_id_key,
--     drop column if exists case_id, drop column if exists listing_url, drop column if exists recipe_id, drop column if exists recipe_version,
--     drop column if exists state, drop column if exists next_check_at, drop column if exists attempts, drop column if exists last_error;
--   -- and restore mpt_scan_is_kept to its previous body (three clauses: kept_at, account_scans, accounts), as in 20261127060000_mpc_9896_option_b_baseline.sql.

-- ===== 1. removal_tasks: new columns (all nullable or defaulted) =====
do $$
declare first_run boolean := not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'removal_tasks' and column_name = 'state');
begin
  alter table public.removal_tasks
    add column if not exists case_id        uuid        not null default gen_random_uuid(),
    add column if not exists listing_url    text,
    add column if not exists recipe_id      text,
    add column if not exists recipe_version integer,
    add column if not exists state          text        not null default 'queued',
    add column if not exists next_check_at  timestamptz,
    add column if not exists attempts       integer     not null default 0,
    add column if not exists last_error     text;

  -- Backfill rows written by the manual flow (MPC-6677), ONLY the first time the state column is added (a re-run must not undo what the engine has done since).
  -- not_started -> queued, in_progress -> human_required (a person is on it), completed -> removed, failed -> blocked.
  -- status and manual_confirmation are not touched. The table is empty on live today; this keeps a rebuilt or restored database coherent.
  -- The updated_at trigger is switched off so a legacy row keeps its real last-change time.
  if first_run then
    alter table public.removal_tasks disable trigger removal_tasks_set_updated_at;
    update public.removal_tasks set state = case status
        when 'in_progress' then 'human_required'
        when 'completed'   then 'removed'
        when 'failed'      then 'blocked'
        else 'queued' end;
    alter table public.removal_tasks enable trigger removal_tasks_set_updated_at;
  end if;
end $$;

-- A case is one removal_tasks row. case_id is its stable public handle (the evidence, events and authorisations point at it).
create unique index if not exists removal_tasks_case_id_key on public.removal_tasks (case_id);
-- The engine's work query: "what is due".
create index if not exists removal_tasks_state_next_check_idx on public.removal_tasks (state, next_check_at);
create index if not exists removal_tasks_created_at_idx on public.removal_tasks (created_at);

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.removal_tasks'::regclass and conname = 'removal_tasks_state_check') then
    alter table public.removal_tasks add constraint removal_tasks_state_check check (state in
      ('queued','discovering','found','submitting','awaiting_email','submitted','recheck_due','removed','still_listed','blocked','human_required'));
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.removal_tasks'::regclass and conname = 'removal_tasks_attempts_check') then
    alter table public.removal_tasks add constraint removal_tasks_attempts_check check (attempts >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.removal_tasks'::regclass and conname = 'removal_tasks_recipe_version_check') then
    alter table public.removal_tasks add constraint removal_tasks_recipe_version_check check (recipe_version is null or recipe_version >= 1);
  end if;
end $$;

comment on column public.removal_tasks.case_id        is 'MPC-11667. Stable handle of this removal case. removal_evidence and removal_authorisations reference it; removal_events carries it as a plain uuid (no foreign key, so the log outlives the case).';
comment on column public.removal_tasks.state          is 'MPC-11667. Engine state: queued, discovering, found, submitting, awaiting_email, submitted, recheck_due, removed, still_listed, blocked, human_required. Open = not removed / still_listed; an open case keeps its scan from the purge. The older status column is the MPC-6677 manual flow and is not changed.';
comment on column public.removal_tasks.next_check_at  is 'MPC-11667. When the engine should next look at this case (re-check or retry). NULL = nothing scheduled.';
comment on column public.removal_tasks.recipe_version is 'MPC-11667. Version of the broker recipe that ran the last step; also written to removal_events so the success rate can be cut per recipe version.';

-- ===== 2. New tables. RLS enabled and forced, service_role only. =====
create table if not exists public.removal_evidence (
  id           uuid        primary key default gen_random_uuid(),
  case_id      uuid        not null references public.removal_tasks (case_id) on delete cascade,
  kind         text        not null check (char_length(kind) between 1 and 40),
  r2_key       text        not null check (char_length(r2_key) between 1 and 512),
  sha256       text        not null check (sha256 ~ '^[0-9a-f]{64}$'),
  http_status  integer     check (http_status is null or http_status between 100 and 599),
  captured_at  timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
comment on table public.removal_evidence is 'MPC-11667. One captured file per row (screenshot, page copy) held in the R2 bucket EVIDENCE (MPC-11666); this table keeps the key and the SHA-256. Deleted with its case; the R2 object must be removed by the job that deletes the case. service_role only.';

-- removal_events: append only. created_at only: a row is never updated, so there is no updated_at to keep.
create table if not exists public.removal_events (
  id             uuid        primary key default gen_random_uuid(),
  case_id        uuid        not null,
  from_state     text        check (from_state is null or from_state in
                   ('queued','discovering','found','submitting','awaiting_email','submitted','recheck_due','removed','still_listed','blocked','human_required')),
  to_state       text        not null check (to_state in
                   ('queued','discovering','found','submitting','awaiting_email','submitted','recheck_due','removed','still_listed','blocked','human_required')),
  recipe_version integer     check (recipe_version is null or recipe_version >= 1),
  duration_ms    integer     check (duration_ms is null or duration_ms >= 0),
  outcome        text        check (outcome is null or char_length(outcome) <= 40),
  reason_code    text        check (reason_code is null or char_length(reason_code) <= 80),
  created_at     timestamptz not null default now()
);
comment on table public.removal_events is 'MPC-11667. Append-only log of every state change; the source of the confirmed-removal rate. No user id and no free text: case_id, states, timings and short codes only. Never updated or deleted (trigger + grants), so it has no updated_at. case_id is not a foreign key on purpose: erasing a person erases the case, the evidence and the authorisation, and leaves this anonymous count. service_role only.';

create table if not exists public.removal_authorisations (
  id              uuid        primary key default gen_random_uuid(),
  user_id         uuid        not null references public.users (id) on delete cascade,
  case_id         uuid        references public.removal_tasks (case_id) on delete cascade,
  jurisdiction    text        not null check (char_length(jurisdiction) between 2 and 40),
  scope           text        not null check (char_length(scope) between 1 and 200),
  document_sha256 text        not null check (document_sha256 ~ '^[0-9a-f]{64}$'),
  signed_at       timestamptz not null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
comment on table public.removal_authorisations is 'MPC-11667. The person''s signed authority for a removal: who, where (jurisdiction), what (scope), and the SHA-256 of the exact document they signed. case_id NULL = authority covers every case in the scope. Deleted with the person. service_role only.';

-- Append only: nothing may update, delete or truncate a removal_events row, whoever asks (the table owner included).
create or replace function public.mpt_removal_events_append_only() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'removal_events is append-only (% refused)', tg_op using errcode = '42501';
end $$;
revoke all on function public.mpt_removal_events_append_only() from public, anon, authenticated;

drop trigger if exists removal_events_no_change on public.removal_events;
create trigger removal_events_no_change before update or delete on public.removal_events for each row execute function public.mpt_removal_events_append_only();
drop trigger if exists removal_events_no_truncate on public.removal_events;
create trigger removal_events_no_truncate before truncate on public.removal_events for each statement execute function public.mpt_removal_events_append_only();

drop trigger if exists removal_evidence_set_updated_at on public.removal_evidence;
create trigger removal_evidence_set_updated_at before update on public.removal_evidence for each row execute function public.mpt_set_updated_at();
drop trigger if exists removal_authorisations_set_updated_at on public.removal_authorisations;
create trigger removal_authorisations_set_updated_at before update on public.removal_authorisations for each row execute function public.mpt_set_updated_at();

-- ===== 3. Indexes, RLS, grants =====
create index if not exists removal_evidence_case_id_idx        on public.removal_evidence (case_id);
create index if not exists removal_evidence_created_at_idx     on public.removal_evidence (created_at);
create index if not exists removal_events_case_id_idx          on public.removal_events (case_id);
create index if not exists removal_events_created_at_idx       on public.removal_events (created_at);
create index if not exists removal_authorisations_case_id_idx  on public.removal_authorisations (case_id);
create index if not exists removal_authorisations_user_id_idx  on public.removal_authorisations (user_id);
create index if not exists removal_authorisations_created_at_idx on public.removal_authorisations (created_at);

alter table public.removal_evidence        enable row level security;
alter table public.removal_evidence        force  row level security;
alter table public.removal_events          enable row level security;
alter table public.removal_events          force  row level security;
alter table public.removal_authorisations  enable row level security;
alter table public.removal_authorisations  force  row level security;

revoke all on table public.removal_evidence, public.removal_events, public.removal_authorisations from public, anon, authenticated;
grant select, insert, update, delete on table public.removal_evidence       to service_role;
grant select, insert, update, delete on table public.removal_authorisations to service_role;
grant select, insert                 on table public.removal_events         to service_role;   -- no update, no delete, no truncate

-- ===== 4. An open removal case keeps its scan out of the purge =====
-- The purge (mpt_purge_free_records, called by mpt_purge_expired_scans) and the countdown notices both skip a scan for which mpt_scan_is_kept is true.
-- Since the MPC-9890 rewrite that function no longer looks at removal tasks, although the scan -> signals -> removal_tasks cascade would delete the case with the scan
-- (owner decision 2026-10-27, MPC-8659: never purge a scan with an open removal task). This restores that, using the new state.
-- Same signature, same attributes, same first three clauses; one clause added.
create or replace function public.mpt_scan_is_kept(p_scan public.scans) returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select p_scan.kept_at is not null
      or exists (select 1 from public.account_scans l where l.scans_id = p_scan.id)
      or exists (select 1 from public.accounts a where a.email = lower(p_scan.email_scanned))
      or exists (select 1 from public.removal_tasks r join public.signals g on g.id = r.signal_id
                  where g.scan_id = p_scan.id and r.state not in ('removed', 'still_listed'));
$$;

