-- MPC-11660: public.plans gets the per-case price shape. ADDITIVE and idempotent (applying it twice changes nothing and errors on nothing).
-- Applied by manual dispatch of deploy-supabase.yml, never on merge. S1 (MPC-11658) is merged and deployed (2026-12-01).
--
-- Decided 2026-11-29 (sector page section 9, Chris): HK$250 for the first listing, +HK$50 for each additional listing, capped at HK$700 per case.
-- Priced per confirmed removal, per case. NOT per-year unlimited. Amounts are in cents of the row's currency: HK$250 = 25000.
--
-- What this adds
--   public.plans  + billing_unit ('month' = the existing monthly tiers, 'case' = per case), first_listing_cents, additional_listing_cents, case_cap_cents.
--                 currency accepts 'usd' (the monthly tiers) and 'hkd' (the per-case price).
--   a row 'removal' (billing_unit 'case', hkd 25000 / 5000 / 70000). The numbers live here and only here: /pricing, Terms and the charge gate all read this row.
--   The charge amount is computed by public.mpt_removal_charge (next migration), never from a fixed Stripe price, so a case row may not hold stripe_price_id.
--
-- What this does NOT do
--   It does not retire Basic, Pro or Executive. /report and the report email still quote the Basic price from this table, and plan_scan_allowance and
--   capability_min_tier still key on those four tier names. Retiring them is a separate step once those pages are reworded (update public.plans set active = false ...).
--
-- ROLLBACK (data in the new columns and the removal row is lost; nothing else depends on them yet):
--   delete from public.plans where slug = 'removal';
--   alter table public.plans drop constraint if exists plans_per_case_shape_check, drop constraint if exists plans_billing_unit_check, drop constraint if exists plans_currency_check;
--   alter table public.plans drop column if exists billing_unit, drop column if exists first_listing_cents, drop column if exists additional_listing_cents, drop column if exists case_cap_cents;
--   alter table public.plans add constraint plans_currency_check check (currency = 'usd');
--   -- and, ONLY if this migration created the table (it did on live, 2026-12-01; check first that nothing else reads it): drop table public.plans;

-- ===== 0. public.plans may not exist on live (found 2026-12-01 HKT: the MPC-7502 table migration, supabase/migrations_archive/20261014080000_mpc_7502_plans.sql, never reached the live database
-- and the site has been showing the committed snapshot of it). create ... if not exists makes this a no-op wherever the table is already there (CI, a rebuilt database). The four seeded
-- tiers are the ones /pricing and the snapshot already show (Free, Basic, Pro, Executive), so nothing the visitor sees changes. Copied from the MPC-7502 migration, policies made idempotent.
create table if not exists public.plans (
  slug                text primary key check (slug ~ '^[a-z][a-z0-9_]{0,31}$'),
  name                text not null check (char_length(name) between 1 and 40),
  monthly_price_cents integer not null check (monthly_price_cents >= 0),
  currency            text not null default 'usd' check (currency = 'usd'),
  scans_label         text not null check (char_length(scans_label) <= 80),
  note                text check (char_length(note) <= 120),
  sort_order          integer not null unique,
  active              boolean not null default true,
  stripe_price_id     text check (stripe_price_id is null or stripe_price_id ~ '^price_[A-Za-z0-9]+$'),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  -- the free plan never has a Stripe price; paid plans may get one when checkout goes live
  check (monthly_price_cents > 0 or stripe_price_id is null)
);

comment on table public.plans is 'MPC-7502. Pricing source of truth. Public read of active rows (no stripe_price_id); writes service_role only.';

alter table public.plans enable row level security;
alter table public.plans force row level security;

revoke all on public.plans from anon, authenticated;
grant select (slug, name, monthly_price_cents, currency, scans_label, note, sort_order, active) on public.plans to anon, authenticated;
grant all on public.plans to service_role;

drop policy if exists "public reads active plans" on public.plans;
create policy "public reads active plans" on public.plans
  for select to anon, authenticated using (active);
drop policy if exists "service role full access" on public.plans;
create policy "service role full access" on public.plans
  for all to service_role using (true) with check (true);

insert into public.plans (slug, name, monthly_price_cents, scans_label, note, sort_order) values
  ('free',      'Free',      0,    '1 scan per month',  'No credit card required', 1),
  ('basic',     'Basic',     799,  '5 scans per month',  null,                      2),
  ('pro',       'Pro',       1499, '25 scans per month', null,                      3),
  ('executive', 'Executive', 4999, 'Unlimited scans',    null,                      4)
on conflict (slug) do nothing;

-- ===== 1. the per-case shape =====
alter table public.plans
  add column if not exists billing_unit             text    not null default 'month',
  add column if not exists first_listing_cents      integer,
  add column if not exists additional_listing_cents integer,
  add column if not exists case_cap_cents           integer;

alter table public.plans drop constraint if exists plans_currency_check;
alter table public.plans add constraint plans_currency_check check (currency in ('usd', 'hkd'));

alter table public.plans drop constraint if exists plans_billing_unit_check;
alter table public.plans add constraint plans_billing_unit_check check (billing_unit in ('month', 'case'));

-- A monthly row carries no per-case numbers. A case row carries all three, a positive first-listing price, a cap that is at least the first listing, no monthly
-- price and no Stripe price (the amount is computed, see mpt_removal_charge).
alter table public.plans drop constraint if exists plans_per_case_shape_check;
alter table public.plans add constraint plans_per_case_shape_check check (
  (billing_unit = 'month' and first_listing_cents is null and additional_listing_cents is null and case_cap_cents is null)
  or
  (billing_unit = 'case' and monthly_price_cents = 0 and stripe_price_id is null
     and first_listing_cents is not null and additional_listing_cents is not null and case_cap_cents is not null
     and first_listing_cents > 0 and additional_listing_cents >= 0 and case_cap_cents >= first_listing_cents)
);

comment on column public.plans.billing_unit is 'MPC-11660. month = a monthly tier; case = priced per case (first_listing_cents + additional_listing_cents per extra listing, capped at case_cap_cents), charged only for confirmed removals.';
comment on column public.plans.first_listing_cents is 'MPC-11660. Per-case plans: price of the first confirmed listing in a case, in cents of currency. NULL on monthly plans.';
comment on column public.plans.additional_listing_cents is 'MPC-11660. Per-case plans: price of each further confirmed listing in the same case. NULL on monthly plans.';
comment on column public.plans.case_cap_cents is 'MPC-11660. Per-case plans: the most one case is ever charged. NULL on monthly plans.';

-- The public reads active rows through column grants; the new columns are public prices too.
grant select (billing_unit, first_listing_cents, additional_listing_cents, case_cap_cents) on public.plans to anon, authenticated;

insert into public.plans (slug, name, monthly_price_cents, currency, scans_label, note, sort_order, billing_unit, first_listing_cents, additional_listing_cents, case_cap_cents) values
  ('removal', 'Removal', 0, 'hkd', 'Pay per confirmed removal', 'Not a subscription. A listing we cannot confirm removed is never charged.', 5, 'case', 25000, 5000, 70000)
on conflict (slug) do nothing;
