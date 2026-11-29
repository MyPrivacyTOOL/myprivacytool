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

// from -> allowed next states. Everything not listed is rejected. Decision 7 (MPC-11667c, approved 2026-11-29): removed and still_listed are WORKFLOW states,
// not closure. Whether a case is still ours is is_open (lib/closure.js), not a state name.
export const TRANSITIONS = Object.freeze({
  queued:         ['discovering', 'blocked', 'human_required'],
  discovering:    ['found', 'blocked', 'human_required'],
  found:          ['submitting', 'blocked', 'human_required'],
  submitting:     ['awaiting_email', 'submitted', 'blocked', 'human_required'],
  awaiting_email: ['submitted', 'blocked', 'human_required'],
  submitted:      ['recheck_due', 'blocked'],
  // recheck_due -> recheck_due is the inconclusive check (attempts++). The 11-state list has no "unknown" state; that is where it lives.
  recheck_due:    ['removed', 'still_listed', 'recheck_due', 'blocked', 'human_required'],
  // removed is not terminal: it is re-checked at next_check_at, T+30 and then monthly.
  removed:        ['recheck_due'],
  // still_listed is re-filed (submitting) for at most MAX_ATTEMPTS tries, then a person (human_required). blocked only when no lawful automated route exists.
  still_listed:   ['submitting', 'human_required', 'blocked'],
  blocked:        ['queued', 'submitting', 'human_required'],
  human_required: ['queued', 'found', 'submitting', 'blocked'],
});

/** Every way out of these states is a person's decision. The scheduler never moves a case out of blocked or human_required. */
export const HUMAN_ONLY_FROM = Object.freeze(['blocked', 'human_required']);
export const HUMAN_ACTOR = 'human';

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
 * Leaving 'blocked' or 'human_required' needs ctx.actor === 'human': an explicit human action, never the scheduler.
 */
export function assertTransition(from, to, ctx = {}) {
  if (!STATES.includes(from)) throw new TransitionError('unknown_state', from, to);
  if (!STATES.includes(to)) throw new TransitionError('unknown_state', from, to);
  if (from === to && !TRANSITIONS[from].includes(to)) throw new TransitionError('no_op_transition', from, to);
  if (!TRANSITIONS[from].includes(to)) throw new TransitionError('invalid_transition', from, to);
  if (HUMAN_ONLY_FROM.includes(from) && ctx?.actor !== HUMAN_ACTOR) throw new TransitionError('human_action_required', from, to);
  if (to === 'removed') {
    const sig = ctx && ctx.evidence && Array.isArray(ctx.evidence.signals) ? ctx.evidence.signals : [];
    const distinct = new Set(sig.filter((s) => REMOVAL_SIGNALS.includes(s)));
    if (distinct.size < MIN_REMOVAL_SIGNALS) throw new TransitionError('removed_without_evidence', from, to);
  }
  return to;
}
