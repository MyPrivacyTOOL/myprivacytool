// MPC-11668: mpt-removal entry point. Deliberately inert: the recipe engine lives in lib/ and recipes/ and is exercised by
// test/*.test.mjs only. workers_dev = false and there is no deploy workflow, so this cannot be reached from the internet.
// MPC-11666: the queue and email handlers below do ONE thing, the smoke test (lib/smoke.js), and only while SMOKE_ENABLED is exactly "true" (it is "false").
// With it off, the Email Worker rejects every mail and the queue consumer retries every message. The recipe engine is still not wired to either.
// MPC-11671: the scheduled handler below runs the re-check on a cron, and does nothing today (lib/scheduled.js).
import { smokeQueue, smokeEmail } from './lib/smoke.js';
export { VERDICTS, validateRecipe, assertRecipe, runVerify } from './lib/recipe.js';
export { STATES, TRANSITIONS, assertTransition, isBillableCheck, MAX_INCONCLUSIVE_CHECKS, MAX_RESUBMITS } from './lib/state.js';
export { recordOutcome, isDisabled } from './lib/autoDisable.js';
export { runSubmit } from './lib/run.js';
// MPC-11671: re-check run, schedule, evidence rows and the signed receipt. Pure logic with injected ports; the receipt route is mounted by fetch() below (lib/receiptRoute.js).
export { runDueRechecks, runDueRechecksIfEnabled, applyVerdict, decideNext, RECHECKABLE_STATES } from './lib/recheck.js';
export { removalEnabled } from './lib/flag.js';
export { nextCheckAt, nextCheckAfter, recheckDates } from './lib/schedule.js';
export { storeEvidence, EVIDENCE_REASON } from './lib/evidence.js';
export { eventToRow, rowToEvent, evidenceToRow, rowToEvidence, rowToCase, casePatchToRow } from './lib/rows.js';
export { buildReceipt, buildReceiptFromRows, receiptInputFromRows, ReceiptRebuildError, receiptDate, signReceipt, verifyReceipt, renderReceiptHtml, handleReceiptRequest } from './lib/receipt.js';
export { RECIPES } from './recipes/index.js';
// MPC-11671: the database ports and the cron entry. Inert by construction: see lib/scheduled.js for the three things that must all be true before a run starts.
export { removalDb, makePorts } from './lib/db.js';
export { runScheduled } from './lib/scheduled.js';
export { smokeEnabled, smokeQueue, smokeEmail } from './lib/smoke.js';

import { runScheduled } from './lib/scheduled.js';
import { routeReceipt } from './lib/receiptRoute.js';
export { receiptToken, receiptTokenValid, routeReceipt } from './lib/receiptRoute.js';

export default {
  // MPC-11671: the only route is GET /receipt/<case_id>.<token> (lib/receiptRoute.js), closed unless REMOVAL_ENABLED is "true" and the token matches. Everything else is 404.
  async fetch(request, env) {
    return (await routeReceipt(request, env)) ?? new Response('mpt-removal is not live', { status: 404 });
  },
  // MPC-11671: the daily re-check. No page fetcher exists in this repo yet (the browser layer is MPC-11665/MPC-11666), so none is passed and every run returns
  // { ran: false, reason: ... } and touches nothing. When the browser layer lands it is passed here. REMOVAL_ENABLED is "true" (since 2026-12-01) but a run still needs the database secrets and a fetcher.
  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      runScheduled(env, { now: new Date(event?.scheduledTime ?? Date.now()) })
        .then((r) => console.log(JSON.stringify({ job: 'removal_recheck', ...r })))
        .catch((e) => console.error('removal recheck failed:', String(e?.code ?? e?.name ?? 'Error'))),
    );
  },
  queue: (batch, env) => smokeQueue(batch, env),
  email: (message, env) => smokeEmail(message, env),
};
