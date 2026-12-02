-- CK-11392 (MPC-7647): purge function for the Spam Shield waitlist (public.hk_shield_waitlist, CK-11387).
-- The /HongKongSpam form says: "We delete your email if nothing is built within 12 months, or when you ask."
-- Chris answered on 2026-12-02 that the 12 months count from each person's signup date (option A, CK-11392).
--
-- THIS MIGRATION DELETES NOTHING AND SCHEDULES NOTHING. It only adds a function and a counts-only log table.
--   * public.mpt_purge_hk_shield_waitlist(p_cutoff, p_dry_run, p_allow_early)
--       - p_dry_run defaults to TRUE: it counts the rows older than the cut-off and deletes nothing.
--       - p_cutoff defaults to now() - 12 months (measured on created_at, the signup time).
--       - A cut-off in the future is refused. NULL arguments are refused.
--       - A REAL run with a cut-off newer than 12 months ago is refused unless p_allow_early is true (for example if Chris
--         decides in writing to purge early after a Stop). A dry run may use any past cut-off.
--       - Returns jsonb {dry_run, cutoff, rows_matched, rows_deleted}; every run is logged.
--   * public.hk_shield_waitlist_purge_log: one row per run, counts only, never an address.
-- Both are service_role only (anon and authenticated cannot execute or read). No pg_cron job is created here: scheduling
-- and the first real deletion need Chris's written approval, quoted on CK-11392 with an HKT timestamp.
-- Deletion on request (an email to privacy@myprivacytool.io) is a separate manual route and is not built here.
--
-- Rollback (new migration, do not edit this one):
--   drop function if exists public.mpt_purge_hk_shield_waitlist(timestamptz, boolean, boolean);
--   drop table if exists public.hk_shield_waitlist_purge_log;

create table if not exists public.hk_shield_waitlist_purge_log (
  id           bigint generated always as identity primary key,
  logged_at    timestamptz not null default now(),
  kind         text not null check (kind in ('dry_run', 'purge')),
  cutoff       timestamptz not null,
  rows_matched integer not null check (rows_matched >= 0),
  rows_deleted integer not null check (rows_deleted >= 0),
  note         text
);
comment on table public.hk_shield_waitlist_purge_log is 'CK-11392. One row per run of mpt_purge_hk_shield_waitlist. Counts only: no email address is ever written here.';

alter table public.hk_shield_waitlist_purge_log enable row level security;
alter table public.hk_shield_waitlist_purge_log force row level security;
revoke all on public.hk_shield_waitlist_purge_log from public, anon, authenticated;
grant all on public.hk_shield_waitlist_purge_log to service_role;
drop policy if exists "service role full access" on public.hk_shield_waitlist_purge_log;
create policy "service role full access" on public.hk_shield_waitlist_purge_log
  for all to service_role using (true) with check (true);

create or replace function public.mpt_purge_hk_shield_waitlist(
  p_cutoff      timestamptz default (now() - interval '12 months'),
  p_dry_run     boolean     default true,
  p_allow_early boolean     default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  n_matched integer := 0;
  n_deleted integer := 0;
begin
  if p_cutoff is null or p_dry_run is null or p_allow_early is null then
    raise exception 'mpt_purge_hk_shield_waitlist: cutoff, dry_run and allow_early must not be null';
  end if;
  if p_cutoff > now() then
    raise exception 'mpt_purge_hk_shield_waitlist: cutoff % is in the future', p_cutoff;
  end if;
  if not p_dry_run and p_cutoff > now() - interval '12 months' and not p_allow_early then
    raise exception 'mpt_purge_hk_shield_waitlist: a real run needs a cutoff of 12 months ago or older (got %); pass p_allow_early only with Chris''s written approval', p_cutoff;
  end if;

  select count(*) into n_matched from public.hk_shield_waitlist where created_at < p_cutoff;

  if not p_dry_run then
    delete from public.hk_shield_waitlist where created_at < p_cutoff;
    get diagnostics n_deleted = row_count;
  end if;

  insert into public.hk_shield_waitlist_purge_log (kind, cutoff, rows_matched, rows_deleted, note)
  values (case when p_dry_run then 'dry_run' else 'purge' end, p_cutoff, n_matched, n_deleted,
          case when p_allow_early then 'allow_early' else '12 months after signup' end);

  return jsonb_build_object('dry_run', p_dry_run, 'cutoff', p_cutoff, 'rows_matched', n_matched, 'rows_deleted', n_deleted);
end $$;

comment on function public.mpt_purge_hk_shield_waitlist(timestamptz, boolean, boolean) is 'CK-11392. Deletes hk_shield_waitlist rows created before the cutoff (default 12 months ago). DRY RUN BY DEFAULT. service_role only. Not scheduled: a schedule and the first real run need Chris''s written approval.';

revoke all on function public.mpt_purge_hk_shield_waitlist(timestamptz, boolean, boolean) from public, anon, authenticated;
grant execute on function public.mpt_purge_hk_shield_waitlist(timestamptz, boolean, boolean) to service_role;
