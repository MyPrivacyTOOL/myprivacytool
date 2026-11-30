// MPC-11668: the removal case state machine.
//
// STATES is the list in the MPC-11667 task ("BUILD — Removal schema and state machine"): queued, discovering, found, submitting,
// awaiting_email, submitted, recheck_due, removed, still_listed, blocked, human_required.
// The MPC-11667 migration (20261129040000) is on main. Its removal_tasks_state_check lists exactly these eleven; test/spine.test.mjs diffs the two,
// so a twelfth state on either side fails CI. `unknown` is NOT a state: it is a check OUTCOME (listed | removed | unknown, VERDICTS in recipe.js).
// An unknown check leaves the case in recheck_due. The transition table below is the Worker's own: no SQL enforces transitions.

import { MIN_REMOVAL_SIGNALS, REMOVAL_SIGNALS } from './recipe.js';

export const STATES = Object.freeze([
  'queued', 'discovering', 'found', 'submitting', 'awaiting_email', 'submitted',
  'recheck_due', 'removed', 'still_listed', 'blocked', 'human_required',
]);

// from -> allowed next states. Everything not listed is rejected.
export const TRANSITIONS = Object.freeze({
  queued:         ['discovering', 'blocked', 'human_required'],
  discovering:    ['found', 'blocked', 'human_required'],
  found:          ['submitting', 'blocked', 'human_required'],
  submitting:     ['awaiting_email', 'submitted', 'blocked', 'human_required'],
  awaiting_email: ['submitted', 'blocked', 'human_required'],
  submitted:      ['recheck_due', 'blocked'],
  // recheck_due -> recheck_due is the inconclusive check (decision 7, 2.2): the case stays due; 'unknown' is the check's OUTCOME, not a state. Three in a row go to human_required.
  recheck_due:    ['recheck_due', 'removed', 'still_listed', 'blocked', 'human_required'],
  // removed is not terminal: one monthly re-check of removed cases is in v1 (build spec risk "scope creep into monitoring").
  removed:        ['recheck_due'], // decision 7: re-check re-opens a case (T+30, then monthly)
  still_listed:   ['submitting', 'recheck_due', 'blocked', 'human_required'],
  // blocked / human_required -> submitting is an explicit human action only, never the scheduler (the re-check run does not pick these states up).
  blocked:        ['queued', 'submitting', 'human_required'],
  human_required: ['queued', 'found', 'submitting', 'blocked'],
});

/**
 * The one thing billing may count: a check whose verdict is `removed` AND which names both independent signals. One signal is `unknown`.
 * Mirror of removal_events.billable (migration 20261129100000), which is the same predicate over verdict/outcome and signals/reason_code;
 * test/spine.test.mjs keeps the two literals in step. Billing is not built; this is what it will read.
 */
export function isBillableCheck(check) {
  const signals = new Set(Array.isArray(check?.signals) ? check.signals : []);
  return check?.verdict === 'removed' && signals.size >= MIN_REMOVAL_SIGNALS && REMOVAL_SIGNALS.every((s) => signals.has(s));
}

/** Decision 7, 2.2: three inconclusive re-checks in a row, or a fourth failed removal (three resubmits used), hand the case to a person. */
export const MAX_INCONCLUSIVE_CHECKS = 3;
export const MAX_RESUBMITS = 3;

export class TransitionError extends Error {
  constructor(code, from, to) {
    super(`${code}: ${from} -> ${to}`);
    this.name = 'TransitionError';
    this.code = code;
    this.from = from;
    this.to = to;
  }
}

export function canTransition(from, to) {
  return STATES.includes(from) && STATES.includes(to) && TRANSITIONS[from].includes(to);
}

/**
 * Validate one transition; throws TransitionError otherwise. Returns `to` so callers can write `state = assertTransition(...)`.
 * Moving to 'removed' also needs evidence: { signals: [...] } naming at least two distinct independent signals.
 */
export function assertTransition(from, to, ctx = {}) {
  if (!STATES.includes(from)) throw new TransitionError('unknown_state', from, to);
  if (!STATES.includes(to)) throw new TransitionError('unknown_state', from, to);
  if (from === to && !TRANSITIONS[from].includes(to)) throw new TransitionError('no_op_transition', from, to);
  if (!TRANSITIONS[from].includes(to)) throw new TransitionError('invalid_transition', from, to);
  if (to === 'removed') {
    const sig = ctx && ctx.evidence && Array.isArray(ctx.evidence.signals) ? ctx.evidence.signals : [];
    const distinct = new Set(sig.filter((s) => REMOVAL_SIGNALS.includes(s)));
    if (distinct.size < MIN_REMOVAL_SIGNALS) throw new TransitionError('removed_without_evidence', from, to);
  }
  return to;
}
