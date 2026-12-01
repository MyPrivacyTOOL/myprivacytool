// MPC-7502: tests for scripts/sync-plans.mjs (node --test). No network: fetch is injected.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SNAPSHOT, fetchPlans, serialize, validatePlans } from "./sync-plans.mjs";

const row = (o) => ({ slug: "pro", name: "Pro", monthly_price_cents: 1499, scans_label: "25 scans per month", note: null, sort_order: 3, ...o });
const FREE = row({ slug: "free", name: "Free", monthly_price_cents: 0, sort_order: 1, note: "No credit card required" });
const reply = (body, status = 200) => async () => ({ ok: status < 400, status, json: async () => body });

test("validatePlans orders by sort_order, drops sort_order and defaults note to null", () => {
  const out = validatePlans([row({ sort_order: 3 }), FREE, row({ slug: "basic", name: "Basic", monthly_price_cents: 799, sort_order: 2, note: undefined })]);
  assert.deepEqual(out.map((p) => p.slug), ["free", "basic", "pro"]);
  assert.ok(out.every((p) => !("sort_order" in p)) && out[1].note === null);
});

test("validatePlans refuses data it cannot trust", () => {
  assert.throws(() => validatePlans([]), /no plans/);
  assert.throws(() => validatePlans("x"), /no plans/);
  assert.throws(() => validatePlans([FREE, row({ monthly_price_cents: -1 })]), /bad price/);
  assert.throws(() => validatePlans([FREE, row({ monthly_price_cents: 14.99 })]), /bad price/);
  assert.throws(() => validatePlans([FREE, row({ slug: "Bad Slug" })]), /bad slug/);
  assert.throws(() => validatePlans([FREE, row({ slug: "free" })]), /duplicate/);
  assert.throws(() => validatePlans([row()]), /free plan/);
  assert.throws(() => validatePlans([{ ...FREE, monthly_price_cents: 100 }]), /free plan/);
  assert.throws(() => validatePlans([FREE, row({ scans_label: "" })]), /scans_label/);
});

test("fetchPlans asks for active rows with the public columns only, and never selects stripe_price_id", async () => {
  let seen;
  const out = await fetchPlans(async (url, init) => { seen = { url, init }; return reply([FREE, row()])(); }, {});
  assert.equal(out.length, 2);
  assert.match(seen.url, /\/rest\/v1\/plans\?select=slug,name,monthly_price_cents,scans_label,note,sort_order,currency,billing_unit,first_listing_cents,additional_listing_cents,case_cap_cents&active=eq\.true&order=sort_order$/);
  assert.ok(!seen.url.includes("stripe"));
  assert.ok(seen.init.headers.apikey && seen.init.headers.Authorization.startsWith("Bearer "));
});

test("fetchPlans fails on an HTTP error so the build keeps the committed snapshot", async () => {
  await assert.rejects(() => fetchPlans(reply({}, 503), {}), /503/);
});

test("the committed snapshot is valid and in serialize() form", () => {
  const text = readFileSync(SNAPSHOT, "utf8");
  const parsed = JSON.parse(text);
  const withOrder = parsed.map((p, i) => ({ ...p, sort_order: i + 1 }));
  assert.deepEqual(validatePlans(withOrder), parsed);
  assert.equal(serialize(parsed), text);
});

// MPC-11660: the per-case row.
const REMOVAL = row({ slug: "removal", name: "Removal", monthly_price_cents: 0, scans_label: "Pay per confirmed removal", note: null, sort_order: 5, currency: "hkd", billing_unit: "case", first_listing_cents: 25000, additional_listing_cents: 5000, case_cap_cents: 70000 });

test("validatePlans keeps the per-case numbers on a case row and adds nothing to a monthly row", () => {
  const out = validatePlans([row({ currency: "usd", billing_unit: "month", first_listing_cents: null, additional_listing_cents: null, case_cap_cents: null }), FREE, REMOVAL]);
  assert.deepEqual(out.map((p) => p.slug), ["free", "pro", "removal"]);
  assert.deepEqual(Object.keys(out[1]), ["slug", "name", "monthly_price_cents", "scans_label", "note"]);
  assert.deepEqual(out[2], { slug: "removal", name: "Removal", monthly_price_cents: 0, scans_label: "Pay per confirmed removal", note: null, currency: "hkd", billing_unit: "case", first_listing_cents: 25000, additional_listing_cents: 5000, case_cap_cents: 70000 });
});

test("validatePlans refuses a malformed per-case row", () => {
  assert.throws(() => validatePlans([FREE, { ...REMOVAL, case_cap_cents: 24999 }]), /cap below/);
  assert.throws(() => validatePlans([FREE, { ...REMOVAL, case_cap_cents: null }]), /case_cap_cents/);
  assert.throws(() => validatePlans([FREE, { ...REMOVAL, first_listing_cents: 0 }]), /first_listing_cents/);
  assert.throws(() => validatePlans([FREE, { ...REMOVAL, currency: "eur" }]), /currency/);
  assert.throws(() => validatePlans([FREE, { ...REMOVAL, monthly_price_cents: 100 }]), /monthly price/);
  assert.throws(() => validatePlans([FREE, { ...REMOVAL, billing_unit: "year" }]), /billing_unit/);
});

// MPC-11660: the committed snapshot is hand-aligned to the migration seed until the migration is applied and the sync reproduces it. This fails if the two drift.
test("the snapshot's per-case row equals the seed in the plans per-case migration", () => {
  const sql = readFileSync(new URL("../supabase/migrations/20261201110000_mpc_11660_plans_per_case.sql", import.meta.url), "utf8");
  const m = sql.match(/\('removal', '([^']+)', 0, '(hkd)', '([^']+)', '([^']+)', (\d+), 'case', (\d+), (\d+), (\d+)\)/);
  assert.ok(m, "the removal seed row was not found in the migration");
  const snap = JSON.parse(readFileSync(SNAPSHOT, "utf8")).find((p) => p.slug === "removal");
  assert.deepEqual(snap, { slug: "removal", name: m[1], monthly_price_cents: 0, scans_label: m[3], note: m[4], currency: m[2], billing_unit: "case", first_listing_cents: Number(m[6]), additional_listing_cents: Number(m[7]), case_cap_cents: Number(m[8]) });
});
