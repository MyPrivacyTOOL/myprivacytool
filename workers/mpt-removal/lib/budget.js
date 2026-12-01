// MPC-11670: the SerpAPI Free plan is the only plan we use (Chris, 2026-11-30: no paid plan, no extra credits, no auto top-up, no card).
// The Free plan is 250 searches a month (serpapi.com/pricing, read 2026-11-29). This stops the code at 200 and keeps 50 as headroom, so a retry or a
// manual check never tips over. Nothing here can buy anything. When the budget is spent the caller gets false and reports `quota_exhausted`
// (not_checked), never "not listed".
//
// Counts ATTEMPTS, taken BEFORE the call (a failed call may still use a search). The counter lives behind two injected functions so the database
// row that backs it is a later task; two workers racing can overshoot by a few, which the 50 reserve absorbs. Keyed by UTC month.
export const SERPAPI_FREE_MONTHLY_SEARCHES = 250;
export const SERPAPI_STOP_AT = 200;

export const monthKey = (d) => d.toISOString().slice(0, 7);

/** load(month) -> number used so far (0 if none); save(month, n). Both may be async. Returns { reserve(), remaining() }. */
export function makeMonthlyBudget({ load, save, now = () => new Date(), stopAt = SERPAPI_STOP_AT }) {
  if (typeof load !== 'function' || typeof save !== 'function') throw new TypeError('budget needs load and save');
  if (!Number.isInteger(stopAt) || stopAt < 0 || stopAt > SERPAPI_FREE_MONTHLY_SEARCHES) throw new RangeError('stopAt must be 0..250 (the Free plan)');
  return {
    /** true = one search is reserved, go ahead. false = the budget is spent (or the counter can not be read): do NOT search. */
    async reserve() {
      try {
        const m = monthKey(now());
        const used = Number(await load(m));
        if (!Number.isFinite(used) || used < 0 || used >= stopAt) return false;
        await save(m, used + 1);
        return true;
      } catch { return false; } // an unreadable or unwritable counter means "do not search": never spend blind
    },
    async remaining() {
      try { return Math.max(0, stopAt - Number(await load(monthKey(now())))); } catch { return 0; }
    },
  };
}
