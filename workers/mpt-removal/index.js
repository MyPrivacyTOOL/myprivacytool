// MPC-11668: mpt-removal entry point. Deliberately inert: the recipe engine lives in lib/ and recipes/ and is exercised by
// test/*.test.mjs only. No queue consumer, no route and no binding until MPC-11666 provisions them. workers_dev = false and there
// is no deploy workflow, so this cannot be reached from the internet.
export { VERDICTS, validateRecipe, assertRecipe, runVerify } from './lib/recipe.js';
export { STATES, TRANSITIONS, assertTransition, isBillableCheck, MAX_INCONCLUSIVE_CHECKS, MAX_RESUBMITS } from './lib/state.js';
export { recordOutcome, isDisabled } from './lib/autoDisable.js';
export { runSubmit } from './lib/run.js';
// MPC-11671: re-check run, schedule, evidence rows and the signed receipt. Pure logic with injected ports; nothing here is scheduled or mounted.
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

import { runScheduled } from './lib/scheduled.js';

export default {
  async fetch() {
    return new Response('mpt-removal is not live', { status: 404 });
  },
  // MPC-11671: the daily re-check. No page fetcher exists in this repo yet (the browser layer is MPC-11665/MPC-11666), so none is passed and every run returns
  // { ran: false, reason: ... } and touches nothing. When the browser layer lands it is passed here, and REMOVAL_ENABLED stays "false" until the owner turns it on.
  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      runScheduled(env, { now: new Date(event?.scheduledTime ?? Date.now()) })
        .then((r) => console.log(JSON.stringify({ job: 'removal_recheck', ...r })))
        .catch((e) => console.error('removal recheck failed:', String(e?.code ?? e?.name ?? 'Error'))),
    );
  },
};
