// MPC-11668: the removal state machine. Every valid transition passes, every other pair throws.
import test from 'node:test';
import assert from 'node:assert/strict';
import { STATES, TRANSITIONS, assertTransition, canTransition, TransitionError } from '../lib/state.js';

const EVIDENCE = { signals: ['page_content', 'search_result'] };
const HUMAN = { actor: 'human' };

test('the states are exactly the eleven named in MPC-11667', () => {
  assert.deepEqual([...STATES], ['queued', 'discovering', 'found', 'submitting', 'awaiting_email', 'submitted', 'recheck_due', 'removed', 'still_listed', 'blocked', 'human_required']);
  assert.deepEqual(Object.keys(TRANSITIONS).sort(), [...STATES].sort(), 'every state has a row, and only states do');
  for (const targets of Object.values(TRANSITIONS)) for (const t of targets) assert.ok(STATES.includes(t), `${t} is a known state`);
});

test('every valid transition is accepted (removed needs evidence)', () => {
  let n = 0;
  for (const [from, targets] of Object.entries(TRANSITIONS)) {
    for (const to of targets) {
      assert.equal(assertTransition(from, to, { evidence: EVIDENCE, ...HUMAN }), to, `${from} -> ${to}`);
      assert.equal(canTransition(from, to), true);
      n++;
    }
  }
  assert.ok(n >= 25, `checked ${n} transitions`);
});

test('every pair that is not in the table is rejected', () => {
  let rejected = 0;
  for (const from of STATES) for (const to of STATES) {
    if (TRANSITIONS[from].includes(to)) continue;
    assert.throws(() => assertTransition(from, to, { evidence: EVIDENCE, ...HUMAN }), TransitionError, `${from} -> ${to}`);
    rejected++;
  }
  assert.ok(rejected > 0);
});

test('a rejected invalid transition names why', () => {
  assert.throws(() => assertTransition('queued', 'removed', { evidence: EVIDENCE }), (e) => e.code === 'invalid_transition' && e.from === 'queued' && e.to === 'removed');
  assert.throws(() => assertTransition('submitted', 'queued'), (e) => e.code === 'invalid_transition');
  assert.throws(() => assertTransition('queued', 'queued'), (e) => e.code === 'no_op_transition');
});

test('unknown states throw', () => {
  assert.throws(() => assertTransition('queued', 'done'), (e) => e.code === 'unknown_state');
  assert.throws(() => assertTransition('nope', 'queued'), (e) => e.code === 'unknown_state');
  assert.throws(() => assertTransition(undefined, 'queued'), (e) => e.code === 'unknown_state');
  assert.throws(() => assertTransition('queued', null), (e) => e.code === 'unknown_state');
  assert.equal(canTransition('queued', 'done'), false);
});

test('removed needs two independent signals as evidence', () => {
  for (const ctx of [undefined, {}, { evidence: {} }, { evidence: { signals: [] } }, { evidence: { signals: ['page_content'] } }, { evidence: { signals: ['page_content', 'page_content'] } }, { evidence: { signals: ['page_content', 'vibes'] } }]) {
    assert.throws(() => assertTransition('recheck_due', 'removed', ctx), (e) => e.code === 'removed_without_evidence', JSON.stringify(ctx));
  }
  assert.equal(assertTransition('recheck_due', 'removed', { evidence: EVIDENCE }), 'removed');
});

test('the happy path and the human path walk the table end to end', () => {
  const path = ['queued', 'discovering', 'found', 'submitting', 'awaiting_email', 'submitted', 'recheck_due', 'removed', 'recheck_due', 'still_listed', 'submitting'];
  for (let i = 0; i < path.length - 1; i++) assertTransition(path[i], path[i + 1], { evidence: EVIDENCE });
  for (const [a, b] of [['found', 'human_required'], ['submitting', 'blocked']]) assertTransition(a, b);
  for (const [a, b] of [['human_required', 'submitting'], ['blocked', 'queued']]) assertTransition(a, b, HUMAN); // only a person leaves these two
});

// ---- decision 7 (MPC-11667c) ----

test('removed -> recheck_due is a legal transition: removed is a workflow state, not an end', () => {
  assert.equal(canTransition('removed', 'recheck_due'), true);
  assert.equal(assertTransition('removed', 'recheck_due'), 'recheck_due');
  assert.deepEqual([...TRANSITIONS.removed], ['recheck_due']);
});

test('an inconclusive check is recheck_due -> recheck_due (the 11-state list has no "unknown"); the same move is a no-op everywhere else', () => {
  assert.equal(assertTransition('recheck_due', 'recheck_due'), 'recheck_due');
  for (const s of STATES.filter((x) => x !== 'recheck_due')) assert.throws(() => assertTransition(s, s, HUMAN), (e) => e.code === 'no_op_transition', s);
});

test('still_listed goes to submitting (a retry), human_required or blocked, and no longer straight back to recheck_due', () => {
  assert.deepEqual([...TRANSITIONS.still_listed].sort(), ['blocked', 'human_required', 'submitting']);
  assert.throws(() => assertTransition('still_listed', 'recheck_due'), (e) => e.code === 'invalid_transition');
});

test('blocked and human_required return to submitting only on an explicit human action, never from the scheduler', () => {
  for (const from of ['blocked', 'human_required']) {
    assert.equal(canTransition(from, 'submitting'), true);
    assert.throws(() => assertTransition(from, 'submitting'), (e) => e.code === 'human_action_required', `${from}: no actor`);
    assert.throws(() => assertTransition(from, 'submitting', { actor: 'scheduler' }), (e) => e.code === 'human_action_required', `${from}: scheduler`);
    assert.throws(() => assertTransition(from, 'submitting', { actor: 'Human ' }), (e) => e.code === 'human_action_required', `${from}: near miss`);
    assert.equal(assertTransition(from, 'submitting', { actor: 'human' }), 'submitting');
    // the guard covers every way out, not just submitting
    for (const to of TRANSITIONS[from]) assert.throws(() => assertTransition(from, to, { evidence: EVIDENCE }), (e) => e.code === 'human_action_required', `${from} -> ${to}`);
  }
  // blocked is also where a case lands when no lawful automated route exists
  assert.equal(assertTransition('still_listed', 'blocked'), 'blocked');
});
