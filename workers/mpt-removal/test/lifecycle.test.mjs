// MPC-11671 / decision 7 (MPC-11667c): the lifecycle rules and closure, as pure functions. node --test, no network, no database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterCheck, resumeByHuman, MAX_ATTEMPTS } from '../lib/lifecycle.js';
import { closePatch, CLOSE_REASONS, ClosureError } from '../lib/closure.js';
import { TransitionError } from '../lib/state.js';

const REMOVED = { verdict: 'removed', signals: ['page_content', 'search_result'] };
const LISTED = { verdict: 'listed', signals: [] };
const UNKNOWN = { verdict: 'unknown', signals: [] };

test('the budget is three', () => assert.equal(MAX_ATTEMPTS, 3));

test('three consecutive inconclusive checks: recheck_due, recheck_due, then human_required; never removed', () => {
  let c = { state: 'submitted', attempts: 0 };
  const path = [];
  for (let i = 0; i < 3; i++) {
    const n = afterCheck(c, UNKNOWN);
    path.push([n.observed, n.state, n.attempts]);
    assert.notEqual(n.state, 'removed');
    c = { state: n.state, attempts: n.attempts };
  }
  assert.deepEqual(path, [['recheck_due', 'recheck_due', 1], ['recheck_due', 'recheck_due', 2], ['recheck_due', 'human_required', 3]]);
  // human_required is a dead end for the scheduler: the next check cannot even start
  assert.throws(() => afterCheck(c, UNKNOWN), TransitionError);
});

test('still_listed retries exactly three times, then human_required', () => {
  let c = { state: 'submitted', attempts: 0 };
  const states = [];
  for (let i = 0; i < 4; i++) {
    const n = afterCheck(c, LISTED);
    assert.equal(n.observed, 'still_listed');
    states.push(n.state);
    c = { state: n.state === 'submitting' ? 'recheck_due' : n.state, attempts: n.attempts }; // the re-filing succeeded and the next check came round
  }
  assert.deepEqual(states, ['submitting', 'submitting', 'submitting', 'human_required']);
  assert.equal(states.filter((s) => s === 'submitting').length, 3);
  assert.equal(c.attempts, 3);
});

test('removed needs both signals; one signal is refused, whatever the attempts', () => {
  assert.deepEqual(afterCheck({ state: 'submitted', attempts: 2 }, REMOVED), { observed: 'removed', state: 'removed', attempts: 0, relisted: false });
  for (const signals of [[], ['page_content'], ['page_content', 'page_content'], ['search_result', 'vibes']]) {
    assert.throws(() => afterCheck({ state: 'recheck_due', attempts: 0 }, { verdict: 'removed', signals }), (e) => e.code === 'removed_without_evidence');
  }
});

test('removed -> recheck_due is how a removed case is checked again; found listed it is a re-listing, re-filed', () => {
  assert.equal(afterCheck({ state: 'removed', attempts: 0 }, REMOVED).state, 'removed');
  const back = afterCheck({ state: 'removed', attempts: 0 }, LISTED);
  assert.deepEqual([back.relisted, back.observed, back.state, back.attempts], [true, 'still_listed', 'submitting', 1]);
  assert.equal(afterCheck({ state: 'submitted', attempts: 0 }, LISTED).relisted, false);
});

test('a case that is not waiting for a check cannot be checked', () => {
  for (const state of ['queued', 'discovering', 'found', 'submitting', 'awaiting_email', 'still_listed', 'blocked', 'human_required']) {
    assert.throws(() => afterCheck({ state, attempts: 0 }, REMOVED), TransitionError, state);
  }
});

test('only a person returns a blocked or human_required case to submitting, and the budget starts again', () => {
  for (const from of ['blocked', 'human_required']) {
    assert.deepEqual(resumeByHuman(from), { state: 'submitting', attempts: 0, last_error: null });
    assert.throws(() => afterCheck({ state: from, attempts: 0 }, UNKNOWN), TransitionError); // the scheduler's path
  }
  assert.throws(() => resumeByHuman('removed'), TransitionError);
  assert.throws(() => resumeByHuman('queued'), TransitionError);
});

// ---- criterion 6: is_open = false only through the four reasons, and no scheduler path sets it ----

test('closePatch accepts exactly the four reasons and builds a consistent closed row', () => {
  assert.deepEqual([...CLOSE_REASONS], ['cancelled', 'blocked', 'subscription_ended', 'superseded']);
  const now = new Date('2026-02-01T00:00:00.000Z');
  for (const r of CLOSE_REASONS) assert.deepEqual(closePatch(r, now), { is_open: false, closed_at: '2026-02-01T00:00:00.000Z', closed_reason: r, next_check_at: null });
  for (const bad of [undefined, null, '', 'removed', 'still_listed', 'human_required', 'timeout', 'recheck_exhausted', 'Cancelled', 'cancelled ', 7]) {
    assert.throws(() => closePatch(bad, now), (e) => e instanceof ClosureError && e.code === 'invalid_close_reason', String(bad));
  }
  assert.throws(() => closePatch('cancelled', 'not a date'), (e) => e.code === 'invalid_close_time');
});

test('no inconclusive, exhausted or removed outcome closes a case: a run of every outcome yields is_open-free results', () => {
  for (const verdict of [REMOVED, LISTED, UNKNOWN]) for (const state of ['submitted', 'recheck_due', 'removed']) for (const attempts of [0, 1, 2, 3]) {
    const n = afterCheck({ state, attempts }, verdict);
    assert.deepEqual(Object.keys(n).sort(), ['attempts', 'observed', 'relisted', 'state']);
  }
  for (const to of ['human_required', 'blocked']) assert.ok(!('is_open' in resumeByHuman('human_required', to === 'blocked' ? 'blocked' : 'submitting')));
});

test('only lib/closure.js can build an is_open = false patch: no other lib file names the closure columns', () => {
  const dir = fileURLToPath(new URL('../lib/', import.meta.url));
  const offenders = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.js'))) {
    if (f === 'closure.js') continue;
    const src = readFileSync(`${dir}${f}`, 'utf8').replace(/\/\/.*$/gm, ''); // comments may talk about it
    if (/closed_reason|closed_at|is_open\s*:\s*false|is_open\s*=\s*false/.test(src)) offenders.push(f);
  }
  assert.deepEqual(offenders, []);
  // and the scheduler (recheck.js) does not even import it
  assert.doesNotMatch(readFileSync(`${dir}recheck.js`, 'utf8'), /^import .*closure\.js/m);
});
