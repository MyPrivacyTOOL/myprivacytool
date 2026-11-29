-- MPC-11670: record HOW a listing was found, on the case row. ADDITIVE and idempotent (applies twice cleanly).
--   public.removal_tasks + discovery_method text, null or one of: search_api (search API + page verification), pasted (the user supplied the URL),
--   licensed (a licensed broker-data lookup). Null = not recorded (rows from before this migration, and cases with no listing yet).
-- Nothing is removed or renamed, no existing row changes, no grant changes.
--
-- Rollback (nothing depends on it yet):
--   alter table public.removal_tasks drop constraint if exists removal_tasks_discovery_method_check, drop column if exists discovery_method;

alter table public.removal_tasks add column if not exists discovery_method text;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.removal_tasks'::regclass and conname = 'removal_tasks_discovery_method_check') then
    alter table public.removal_tasks add constraint removal_tasks_discovery_method_check check (discovery_method is null or discovery_method in ('search_api', 'pasted', 'licensed'));
  end if;
end $$;

comment on column public.removal_tasks.discovery_method is 'MPC-11670. How the listing was found: search_api, pasted or licensed. Null = not recorded.';
