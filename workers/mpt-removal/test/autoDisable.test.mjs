// MPC-11668: three consecutive blocked/unknown outcomes disable one recipe version and raise exactly one alert.
import test from 'node:test';
import assert from 'node:assert/strict';
import { recordOutcome, isDisabled, emptyState } from '../lib/autoDisable.js';

const R = { recipeId: 'spokeo', version: 1 };
const feed = (outcomes, start = emptyState(), id = R) => {
  let state = start; const alerts = [];
  for (const outcome of outcomes) { const r = recordOutcome(state, { ...id, outcome }); state = r.state; if (r.alert) alerts.push(r.alert); }
  return { state, alerts };
};

test('three consecutive failures disable the recipe and a fourth does not re-alert', () => {
  let s = emptyState();
  const first = recordOutcome(s, { ...R, outcome: 'blocked' }); s = first.state;
  const second = recordOutcome(s, { ...R, outcome: 'unknown' }); s = second.state;
  assert.equal(first.alert, null); assert.equal(second.alert, null);
  assert.equal(isDisabled(s, 'spokeo', 1), false);

  const third = recordOutcome(s, { ...R, outcome: 'blocked' }); s = third.state;
  assert.equal(third.disabled, true);
  assert.deepEqual(third.alert, { recipeId: 'spokeo', version: 1, reason: 'three_consecutive_failures', outcomes: ['blocked', 'unknown', 'blocked'] });
  assert.equal(isDisabled(s, 'spokeo', 1), true);

  const fourth = recordOutcome(s, { ...R, outcome: 'blocked' });
  assert.equal(fourth.alert, null, 'no second alert');
  assert.equal(fourth.disabled, true);
  const fifth = recordOutcome(fourth.state, { ...R, outcome: 'unknown' });
  assert.equal(fifth.alert, null);
});

test('exactly one alert across any run of failures', () => {
  assert.equal(feed(Array(10).fill('blocked')).alerts.length, 1);
});

test('a working outcome resets the count: fail, fail, ok, fail, fail does not disable', () => {
  const { state, alerts } = feed(['blocked', 'unknown', 'ok', 'blocked', 'unknown']);
  assert.equal(alerts.length, 0);
  assert.equal(isDisabled(state, 'spokeo', 1), false);
  assert.equal(feed(['blocked', 'blocked', 'listed', 'blocked', 'blocked']).alerts.length, 0);
  assert.equal(feed(['blocked', 'blocked', 'removed', 'blocked', 'blocked']).alerts.length, 0);
});

test('needs_human is neutral: it neither counts as a failure nor clears one', () => {
  assert.equal(feed(Array(6).fill('needs_human')).alerts.length, 0);
  assert.equal(feed(['blocked', 'needs_human', 'blocked', 'needs_human', 'blocked']).alerts.length, 1);
});

test('disabling is per recipe version and per recipe; a version bump starts clean', () => {
  const { state } = feed(['blocked', 'blocked', 'blocked']);
  assert.equal(isDisabled(state, 'spokeo', 1), true);
  assert.equal(isDisabled(state, 'spokeo', 2), false, 'v2 is a different recipe version');
  assert.equal(isDisabled(state, 'whitepages', 1), false);
  assert.equal(feed(['blocked', 'blocked'], state, { recipeId: 'spokeo', version: 2 }).alerts.length, 0);
  assert.equal(feed(['blocked', 'blocked', 'blocked'], state, { recipeId: 'spokeo', version: 2 }).alerts.length, 1, 'v2 gets its own single alert');
});

test('state is not mutated, and the returned alert is the only side effect', () => {
  const s0 = Object.freeze({});
  const r = recordOutcome(s0, { ...R, outcome: 'blocked' });
  assert.deepEqual(s0, {});
  assert.notEqual(r.state, s0);
});

test('bad input throws instead of silently counting', () => {
  assert.throws(() => recordOutcome({}, { ...R, outcome: 'maybe' }), TypeError);
  assert.throws(() => recordOutcome({}, { recipeId: '', version: 1, outcome: 'ok' }), TypeError);
  assert.throws(() => recordOutcome({}, { recipeId: 'x', version: 1.5, outcome: 'ok' }), TypeError);
});
