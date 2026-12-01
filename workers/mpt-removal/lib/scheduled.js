// MPC-11671: what the Worker's cron does. The run starts only when ALL of these hold, checked in this order, and otherwise does nothing and says why:
//   1. REMOVAL_ENABLED is the exact string "true" (lib/flag.js). wrangler.toml sets "true" since 2026-12-01; the checks below are what keep a run from starting.
//   2. SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set (secrets; creating them is a held step, nothing here sets them).
//   3. A page fetcher was supplied. The browser layer (MPC-11665 spike, MPC-11666 Browser Run) is not built, so today none is. This matters: without a fetcher every check
//      would be recorded as `unknown`, and three in a row send a real case to human_required. A missing fetcher must mean "no run", never "failed checks".
// The summary it returns has counts only: no case ids, no URLs, no names. That is also all it logs.

import { removalEnabled } from './flag.js';
import { runDueRechecksIfEnabled } from './recheck.js';
import { makePorts } from './db.js';
import { runEvidenceCleanup } from './evidenceCleanup.js';
import { RECIPES } from '../recipes/index.js';

/**
 * One run never checks more cases than the slowest recipe's per-hour rate limit allows (recipes declare it; spokeo is 6). The cron runs hourly, so the day's
 * capacity is 24 times that, and no broker is asked for more than its declared rate in an hour. Oldest due cases go first.
 */
export const maxCasesPerRun = (recipes = RECIPES) => Math.min(...Object.values(recipes).map((r) => r.rateLimitPerHour));

export async function runScheduled(env, { now = new Date(), fetchPage, fetchImpl, limit = 20 } = {}) {
  if (!removalEnabled(env)) return { ran: false, reason: 'disabled' };
  if (!env?.SUPABASE_URL || !env?.SUPABASE_SERVICE_ROLE_KEY) return { ran: false, reason: 'no_database' };
  // MPC-11666 follow-up: R2 objects whose case is gone. Runs only with the EVIDENCE binding present, is a DRY RUN unless EVIDENCE_CLEANUP_APPLY is "true", and never depends on the page fetcher.
  // The key is added to the summary only when it ran, so a Worker without the bucket returns exactly what it returned before.
  const cleanup = await runEvidenceCleanup(env, { now: now.getTime(), fetchImpl });
  const extra = cleanup ? { cleanup } : {};
  if (typeof fetchPage !== 'function') return { ran: false, reason: 'no_page_fetcher', ...extra };
  const s = await runDueRechecksIfEnabled(env, { now, ports: makePorts(env, { fetchPage, fetchImpl }), limit: Math.min(limit, maxCasesPerRun()) });
  return {
    ran: true,
    examined: s.examined, checked: s.checked, resumed: s.resumed, skipped_disabled: s.skipped_disabled, errors: s.errors,
    alerts: s.alerts.length,
    ...extra,
  };
}
