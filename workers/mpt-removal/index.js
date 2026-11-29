// MPC-11668: mpt-removal entry point. Deliberately inert: the recipe engine lives in lib/ and recipes/ and is exercised by
// test/*.test.mjs only. No queue consumer, no route and no binding until MPC-11666 provisions them. workers_dev = false and there
// is no deploy workflow, so this cannot be reached from the internet.
export { VERDICTS, validateRecipe, assertRecipe, runVerify } from './lib/recipe.js';
export { STATES, TRANSITIONS, HUMAN_ONLY_FROM, assertTransition } from './lib/state.js';
// MPC-11671 / decision 7 (MPC-11667c): the lifecycle after a check, and closing a case (the only place is_open = false is built).
export { afterCheck, resumeByHuman, MAX_ATTEMPTS } from './lib/lifecycle.js';
export { closePatch, CLOSE_REASONS } from './lib/closure.js';
export { recordOutcome, isDisabled } from './lib/autoDisable.js';
export { runSubmit } from './lib/run.js';
// MPC-11671: re-check run, schedule, evidence rows and the signed receipt. Pure logic with injected ports; nothing here is scheduled or mounted.
export { runDueRechecks, applyVerdict, RECHECKABLE_STATES } from './lib/recheck.js';
export { nextCheckAt, nextCheckAfter, recheckDates } from './lib/schedule.js';
export { storeEvidence, EVIDENCE_REASON } from './lib/evidence.js';
export { eventToRow, rowToEvent, evidenceToRow, rowToEvidence, rowToCase, casePatchToRow } from './lib/rows.js';
export { buildReceipt, signReceipt, verifyReceipt, renderReceiptHtml, handleReceiptRequest } from './lib/receipt.js';
export { RECIPES } from './recipes/index.js';

export default {
  async fetch() {
    return new Response('mpt-removal is not live', { status: 404 });
  },
};
