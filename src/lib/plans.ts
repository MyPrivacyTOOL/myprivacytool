import plansData from "@/data/plans.generated.json";

// MPC-7502: the plans come from the Supabase table public.plans, copied into src/data/plans.generated.json by scripts/sync-plans.mjs
// before each build. Change prices in Supabase, not here.
export interface PlanRow {
  slug: string;
  name: string;
  monthly_price_cents: number;
  scans_label: string;
  note: string | null;
  // MPC-11660: present only on a per-case row (billing_unit "case"). Amounts are cents of `currency`. Monthly rows carry none of these.
  currency?: "usd" | "hkd";
  billing_unit?: "month" | "case";
  first_listing_cents?: number;
  additional_listing_cents?: number;
  case_cap_cents?: number;
}

export interface CasePlan extends PlanRow {
  currency: "usd" | "hkd";
  billing_unit: "case";
  first_listing_cents: number;
  additional_listing_cents: number;
  case_cap_cents: number;
}

export const isCasePlan = (p: PlanRow): p is CasePlan => p.billing_unit === "case";

export const PLAN_ROWS = plansData as PlanRow[];

// 799 -> "$7.99", 0 -> "$0", 4900 -> "$49"
export const formatMonthlyPrice = (cents: number): string => {
  const dollars = cents / 100;
  return `$${Number.isInteger(dollars) ? dollars : dollars.toFixed(2)}`;
};

// MPC-11660: every figure on /pricing for per-case plans comes from the plans data; none is typed in code.
// 25000 -> "HK$250", 5000 -> "HK$50", 25050 -> "HK$250.50"
export const formatMoney = (cents: number, currency: "usd" | "hkd"): string => {
  const units = cents / 100;
  const amount = Number.isInteger(units) ? String(units) : units.toFixed(2);
  return `${currency === "hkd" ? "HK$" : "$"}${amount}`;
};

/** What a case with `confirmed` confirmed listings costs: first + (confirmed - 1) * additional, never more than the cap; 0 when nothing is confirmed. */
export const casePrice = (p: CasePlan, confirmed: number): number =>
  confirmed <= 0 ? 0 : Math.min(p.first_listing_cents + (confirmed - 1) * p.additional_listing_cents, p.case_cap_cents);
