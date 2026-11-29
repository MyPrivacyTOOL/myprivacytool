// MPC-11668: the removal state machine. Every valid transition passes, every other pair throws.
import test from 'node:test';
import assert from 'node:assert/strict';
import { STATES, TRANSITIONS, assertTransition, canTransition, TransitionError } from '../lib/state.js';

const EVIDENCE = { signals: ['page_content', 'search_result'] };

test('the states are exactly the eleven named in MPC-11667', () => {
  assert.deepEqual([...STATES], ['queued', 'discovering', 'found', 'submitting', 'awaiting_email', 'submitted', 'recheck_due', 'removed', 'still_listed', 'blocked', 'human_required']);
  assert.deepEqual(Object.keys(TRANSITIONS).sort(), [...STATES].sort(), 'every state has a row, and only states do');
  for (const targets of Object.values(TRANSITIONS)) for (const t of targets) assert.ok(STATES.includes(t), `${t} is a known state`);
});

test('every valid transition is accepted (removed needs evidence)', () => {
  let n = 0;
  for (const [from, targets] of Object.entries(TRANSITIONS)) {
    for (const to of targets) {
      assert.equal(assertTransition(from, to, { evidence: EVIDENCE }), to, `${from} -> ${to}`);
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
    assert.throws(() => assertTransition(from, to, { evidence: EVIDENCE }), TransitionError, `${from} -> ${to}`);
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
  for (const [a, b] of [['found', 'human_required'], ['human_required', 'submitting'], ['submitting', 'blocked'], ['blocked', 'queued']]) assertTransition(a, b);
});
