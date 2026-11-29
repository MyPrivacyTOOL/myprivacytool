-- MPC-11660: public.plans gets the per-case price shape. ADDITIVE and idempotent (applying it twice changes nothing and errors on nothing).
-- DRAFT: written for review. Migrations are applied by manual dispatch of deploy-supabase.yml, never on merge. Do not dispatch before S1 (MPC-11658) has landed.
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
