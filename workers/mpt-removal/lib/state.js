// MPC-11668: the removal case state machine.
//
// STATES is the list in the MPC-11667 task ("BUILD — Removal schema and state machine"): queued, discovering, found, submitting,
// awaiting_email, submitted, recheck_due, removed, still_listed, blocked, human_required.
// NOTE (checked 2026-11-29): the MPC-11667 migration is NOT on main yet (no removal state column or check constraint exists), so
// this table is derived from that task description plus the five-step flow in the build spec, not from SQL. When the migration
// lands, add a test that diffs its check constraint against STATES and fix whichever side is wrong.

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
  recheck_due:    ['removed', 'still_listed', 'blocked', 'human_required'],
  // removed is not terminal: one monthly re-check of removed cases is in v1 (build spec risk "scope creep into monitoring").
  removed:        ['recheck_due'],
  still_listed:   ['submitting', 'recheck_due', 'blocked', 'human_required'],
  blocked:        ['queued', 'human_required'],
  human_required: ['queued', 'found', 'submitting', 'blocked'],
});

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
  if (from === to) throw new TransitionError('no_op_transition', from, to);
  if (!TRANSITIONS[from].includes(to)) throw new TransitionError('invalid_transition', from, to);
  if (to === 'removed') {
    const sig = ctx && ctx.evidence && Array.isArray(ctx.evidence.signals) ? ctx.evidence.signals : [];
    const distinct = new Set(sig.filter((s) => REMOVAL_SIGNALS.includes(s)));
    if (distinct.size < MIN_REMOVAL_SIGNALS) throw new TransitionError('removed_without_evidence', from, to);
  }
  return to;
}
