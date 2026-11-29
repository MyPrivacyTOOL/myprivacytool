// MPC-11671: the re-check run, the two-signal gate, the schedule and evidence rows. node --test, fixtures only, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { applyVerdict, runDueRechecks, checkEventKey, RECHECKABLE_STATES } from '../lib/recheck.js';
import { TransitionError } from '../lib/state.js';
import { nextCheckAt, nextCheckAfter, recheckDates, addMonthsUTC } from '../lib/schedule.js';
import { storeEvidence, evidenceKey, EVIDENCE_REASON } from '../lib/evidence.js';
import { RECIPES } from '../recipes/index.js';
import { PERSON, json } from './helpers.mjs';

const PNG = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
const sha = (b) => createHash('sha256').update(b).digest('hex');

// ---------- the two-signal gate ----------

test('two signals agree (page_content AND search_result both gone) -> removed, with both signals named', () => {
  assert.equal(applyVerdict('submitted', { verdict: 'removed', signals: ['page_content', 'search_result'] }), 'removed');
  assert.equal(applyVerdict('recheck_due', { verdict: 'removed', signals: ['search_result', 'page_content'] }), 'removed');
});

test('one signal -> never removed: no verdict from two signals means the case stays recheck_due', () => {
  assert.equal(applyVerdict('submitted', { verdict: 'unknown', signals: [] }), 'recheck_due');
  // even if a caller passes 'removed' with only one signal, the state machine refuses it
  assert.throws(() => applyVerdict('recheck_due', { verdict: 'removed', signals: ['page_content'] }), (e) => e instanceof TransitionError && e.code === 'removed_without_evidence');
  assert.throws(() => applyVerdict('recheck_due', { verdict: 'removed', signals: ['page_content', 'page_content'] }), TransitionError);
  assert.throws(() => applyVerdict('recheck_due', { verdict: 'removed', signals: [] }), TransitionError);
});

test('conflict (one signal gone, the other still listing) -> still_listed; a removed case found listed again is still_listed too', () => {
  assert.equal(applyVerdict('submitted', { verdict: 'listed', signals: [] }), 'still_listed');
  assert.equal(applyVerdict('removed', { verdict: 'listed', signals: [] }), 'still_listed');
  // still_listed is re-filed, not re-checked: it has no way to recheck_due any more
  assert.throws(() => applyVerdict('still_listed', { verdict: 'listed', signals: [] }), TransitionError);
});

// ---------- schedule ----------

test('schedule: T+14, then T+30 from submission, then monthly', () => {
  const t = '2026-01-01T00:00:00.000Z';
  assert.equal(nextCheckAt(t, 0), '2026-01-15T00:00:00.000Z');
  assert.equal(nextCheckAt(t, 1), '2026-01-31T00:00:00.000Z');
  assert.equal(nextCheckAt(t, 2), '2026-02-28T00:00:00.000Z'); // 31 Jan + 1 month, clamped
  assert.equal(nextCheckAt(t, 3), '2026-03-31T00:00:00.000Z');
  assert.equal(nextCheckAt(t, 4), '2026-04-30T00:00:00.000Z');
  assert.deepEqual(recheckDates(t, 2), ['2026-01-15T00:00:00.000Z', '2026-01-31T00:00:00.000Z']);
  assert.equal(addMonthsUTC('2026-12-15T10:00:00Z', 2).toISOString(), '2027-02-15T10:00:00.000Z');
  assert.throws(() => nextCheckAt(t, -1));
  assert.throws(() => nextCheckAt('not a date', 0));
});

test('a check that runs late skips the slots it missed, so the case is not checked twice in a row to catch up', () => {
  const t = '2026-01-01T00:00:00.000Z';
  assert.equal(nextCheckAfter(t, 1, '2026-01-15T06:00:00.000Z'), '2026-01-31T00:00:00.000Z'); // on time: the normal next slot
  assert.equal(nextCheckAfter(t, 1, '2026-02-10T00:00:00.000Z'), '2026-02-28T00:00:00.000Z'); // 4 weeks late: T+30 and the 31 Jan slot are behind us
  assert.equal(nextCheckAfter(t, 0, '2026-01-14T23:59:59.000Z'), '2026-01-15T00:00:00.000Z');
});

// ---------- evidence ----------

test('evidence: R2 present -> object written under a deterministic key, row has sha256 and http_status', async () => {
  const puts = [];
  const bucket = { put: async (k, b, o) => puts.push({ k, b, o }) };
  const row = await storeEvidence({ bucket, caseId: 'c1', checkIndex: 1, phase: 'after', artifact: 'screenshot', bytes: PNG, httpStatus: 200, capturedAt: '2026-01-15T00:00:00.000Z' });
  assert.equal(row.sha256, sha(PNG));
  assert.equal(row.http_status, 200);
  assert.equal(row.r2_key, evidenceKey({ caseId: 'c1', checkIndex: 1, phase: 'after', artifact: 'screenshot' }));
  assert.equal(row.missing_reason, null);
  assert.equal(puts.length, 1);
});

test('evidence: R2 not provisioned -> row still written, r2_key null, reason code, hash kept', async () => {
  const row = await storeEvidence({ bucket: undefined, caseId: 'c1', checkIndex: 1, phase: 'after', artifact: 'html', bytes: '<html>gone</html>', httpStatus: 404, capturedAt: '2026-01-15T00:00:00.000Z' });
  assert.equal(row.r2_key, null);
  assert.equal(row.missing_reason, EVIDENCE_REASON.R2_NOT_PROVISIONED);
  assert.equal(row.sha256, sha('<html>gone</html>'));
  assert.equal(row.http_status, 404);
});

test('evidence: a failed R2 write or a failed capture is recorded, not dropped, and the error text is not stored', async () => {
  const bad = { put: async () => { throw new Error('secret-token-in-error'); } };
  const a = await storeEvidence({ bucket: bad, caseId: 'c1', checkIndex: 2, phase: 'after', artifact: 'html', bytes: 'x', httpStatus: 200, capturedAt: 't' });
  assert.equal(a.missing_reason, EVIDENCE_REASON.R2_WRITE_FAILED);
  assert.equal(a.r2_key, null);
  assert.ok(!JSON.stringify(a).includes('secret-token'));
  const b = await storeEvidence({ bucket: bad, caseId: 'c1', checkIndex: 2, phase: 'after', artifact: 'screenshot', bytes: null, httpStatus: null, capturedAt: 't' });
  assert.equal(b.missing_reason, EVIDENCE_REASON.CAPTURE_FAILED);
  assert.equal(b.sha256, null);
});

// ---------- the run, against the real Spokeo recipe and its fixtures ----------

const NOW = new Date('2026-01-15T06:00:00.000Z');
const caseRow = (id, extra = {}) => ({ case_id: id, state: 'submitted', recipe_id: 'spokeo', submitted_at: '2026-01-01T00:00:00.000Z', checks_done: 0, next_check_at: '2026-01-15T00:00:00.000Z', ...extra });
const ARTIFACTS = [{ phase: 'after', artifact: 'screenshot', bytes: PNG, httpStatus: 200 }, { phase: 'after', artifact: 'html', bytes: '<html/>', httpStatus: 200 }];

// page fixtures -> what the (future) browser layer would hand over
const REMOVED = { status: 404, html: '', search: json('spokeo-search-empty.json') }; // page gone AND search empty
const ONE_SIGNAL = { status: 404, html: '' }; // page gone, no search result at all
const CONFLICT = { status: 404, html: '', search: json('spokeo-search-listed.json') }; // page gone but search still lists the person

function world(cases, page, { failUpdateOnce = false, health = false } = {}) {
  const state = { cases: structuredClone(cases), events: new Map(), evidence: new Map(), fetches: 0, failUpdateOnce, healthState: {}, page };
  const ports = {
    listDue: async (nowIso, limit) => state.cases.filter((c) => RECHECKABLE_STATES.includes(c.state) && c.next_check_at && c.next_check_at <= nowIso).slice(0, limit),
    fetchPage: async () => { state.fetches++; return { page: state.page, person: PERSON, artifacts: ARTIFACTS }; },
    findEvent: async (k) => state.events.get(k) ?? null,
    storeEvidence: async (row) => { state.evidence.set(`${row.case_id}|${row.check_index}|${row.phase}|${row.artifact}`, row); },
    evidenceBucket: null,
    recordEvent: async (ev) => {
      if (state.events.has(ev.event_key)) return { inserted: false, event: state.events.get(ev.event_key) };
      state.events.set(ev.event_key, ev);
      return { inserted: true, event: ev };
    },
    updateCase: async (id, patch) => {
      if (state.failUpdateOnce && 'state' in patch) { state.failUpdateOnce = false; throw new Error('db down'); }
      Object.assign(state.cases.find((c) => c.case_id === id), patch);
    },
    ...(health ? { health: { load: async () => state.healthState, save: async (s) => { state.healthState = s; } } } : {}),
  };
  return { state, ports };
}

test('two signals agree -> the case ends removed, the event names both signals, and the monthly schedule goes on', async () => {
  const w = world([caseRow('a')], REMOVED);
  await runDueRechecks({ now: NOW, ports: w.ports });
  const ev = w.state.events.get(checkEventKey('a', 1));
  assert.equal(ev.verdict, 'removed');
  assert.deepEqual([...ev.signals].sort(), ['page_content', 'search_result']);
  assert.equal(ev.from_state, 'submitted');
  assert.equal(w.state.cases[0].state, 'removed');
  assert.equal(w.state.cases[0].next_check_at, '2026-01-31T00:00:00.000Z'); // removed is re-checked at T+30, then monthly
  assert.equal(w.state.cases[0].attempts, 0);
  assert.equal(ev.recipe_version, RECIPES.spokeo.version);
});

test('one signal -> unknown, the case is NOT removed and is checked again at T+30', async () => {
  const w = world([caseRow('a')], ONE_SIGNAL);
  await runDueRechecks({ now: NOW, ports: w.ports });
  assert.equal(w.state.events.get(checkEventKey('a', 1)).verdict, 'unknown');
  assert.equal(w.state.cases[0].state, 'recheck_due');
  assert.equal(w.state.cases[0].next_check_at, '2026-01-31T00:00:00.000Z');
  // picked up again at T+30, and the monthly slot follows
  const again = await runDueRechecks({ now: new Date('2026-01-31T01:00:00.000Z'), ports: w.ports });
  assert.equal(again.checked, 1);
  assert.equal(w.state.cases[0].checks_done, 2);
  assert.equal(w.state.cases[0].next_check_at, '2026-02-28T00:00:00.000Z');
  assert.ok(![...w.state.events.values()].some((e) => e.to_state === 'removed'));
});

test('conflict -> the check saw still_listed, and the case is re-filed (submitting) with attempts 1, due now', async () => {
  const w = world([caseRow('a')], CONFLICT);
  await runDueRechecks({ now: NOW, ports: w.ports });
  const ev = w.state.events.get(checkEventKey('a', 1));
  assert.equal(ev.verdict, 'listed');
  assert.equal(ev.to_state, 'still_listed'); // what the check saw
  assert.equal(w.state.cases[0].state, 'submitting'); // where the case goes
  assert.equal(w.state.cases[0].attempts, 1);
  assert.equal(w.state.cases[0].next_check_at, NOW.toISOString());
  // the re-check run does not pick a submitting case up again: the submit step owns it
  assert.equal((await runDueRechecks({ now: NOW, ports: w.ports })).examined, 0);
});

test('re-running the run twice in one window creates one event per case', async () => {
  const w = world([caseRow('a'), caseRow('b'), caseRow('c', { next_check_at: '2026-02-01T00:00:00.000Z' }), caseRow('d', { state: 'queued' })], REMOVED);
  const first = await runDueRechecks({ now: NOW, ports: w.ports });
  const second = await runDueRechecks({ now: NOW, ports: w.ports });
  assert.equal(first.checked, 2);
  assert.equal(second.examined, 0);
  assert.equal(w.state.events.size, 2);
  assert.deepEqual([...w.state.events.keys()].sort(), [checkEventKey('a', 1), checkEventKey('b', 1)]);
  assert.equal(w.state.fetches, 2);
  assert.equal(w.state.evidence.size, 4); // two artifacts per case, r2_key null while the bucket is absent
  assert.ok([...w.state.evidence.values()].every((r) => r.r2_key === null && r.missing_reason === EVIDENCE_REASON.R2_NOT_PROVISIONED && r.sha256));
});

test('a crash after the event but before the case update does not write a second event or fetch again', async () => {
  const w = world([caseRow('a')], REMOVED, { failUpdateOnce: true });
  const first = await runDueRechecks({ now: NOW, ports: w.ports });
  assert.equal(first.errors, 1);
  assert.equal(w.state.events.size, 1);
  assert.equal(w.state.cases[0].state, 'submitted'); // still due
  const second = await runDueRechecks({ now: NOW, ports: w.ports });
  assert.equal(second.resumed, 1);
  assert.equal(w.state.events.size, 1);
  assert.equal(w.state.fetches, 1);
  assert.equal(w.state.cases[0].state, 'removed');
});

test('a verify failure records no event, leaves the case due, and keeps only an error code', async () => {
  const w = world([caseRow('a'), caseRow('b', { recipe_id: 'not-a-recipe' })], REMOVED);
  w.ports.fetchPage = async (c) => { if (c.case_id === 'a') throw new TypeError('https://broker.test/?token=abc'); return { page: REMOVED, person: PERSON, artifacts: [] }; };
  const r = await runDueRechecks({ now: NOW, ports: w.ports });
  assert.equal(r.errors, 2);
  assert.equal(w.state.events.size, 0);
  assert.deepEqual(w.state.cases.map((c) => c.state), ['submitted', 'submitted']);
  assert.equal(w.state.cases[0].last_error, 'TypeError');
  assert.equal(w.state.cases[1].last_error, 'recipe_not_registered');
});

test('auto-disable from MPC-11668 is honoured: three unknown checks disable the recipe version, one alert, then cases are skipped', async () => {
  const w = world([caseRow('a'), caseRow('b'), caseRow('c'), caseRow('d')], ONE_SIGNAL, { health: true });
  const r = await runDueRechecks({ now: NOW, ports: w.ports });
  assert.equal(r.checked, 3);
  assert.equal(r.alerts.length, 1);
  assert.equal(r.alerts[0].reason, 'three_consecutive_failures');
  assert.equal(r.skipped_disabled, 1);
  assert.equal(w.state.cases[3].state, 'submitted'); // left due, not marked anything
});

// ---------- decision 7 (MPC-11667c): removed is a workflow state, not closure ----------

test('a removed case is re-checked at next_check_at (monthly) and stays removed, with attempts reset and is_open untouched', async () => {
  const w = world([caseRow('a', { state: 'removed', checks_done: 1, attempts: 2, is_open: true, next_check_at: '2026-01-31T00:00:00.000Z' })], REMOVED);
  w.state.events.set(checkEventKey('a', 1), { event_key: checkEventKey('a', 1), case_id: 'a', check_index: 1, checked_at: '2026-01-15T06:00:00.000Z', to_state: 'removed', verdict: 'removed', signals: ['page_content', 'search_result'] });
  const r = await runDueRechecks({ now: new Date('2026-01-31T06:00:00.000Z'), ports: w.ports });
  assert.equal(r.checked, 1);
  const c = w.state.cases[0];
  assert.equal(w.state.events.get(checkEventKey('a', 2)).from_state, 'removed');
  assert.equal(c.state, 'removed');
  assert.equal(c.attempts, 0);
  assert.equal(c.next_check_at, '2026-02-28T00:00:00.000Z');
  assert.equal(c.is_open, true);
});

test('a removed case found listed again is re-filed: the event says it came from removed, the case goes to submitting', async () => {
  const w = world([caseRow('a', { state: 'removed', checks_done: 1, next_check_at: '2026-01-31T00:00:00.000Z' })], CONFLICT);
  await runDueRechecks({ now: new Date('2026-01-31T06:00:00.000Z'), ports: w.ports });
  const ev = w.state.events.get(checkEventKey('a', 2));
  assert.deepEqual([ev.from_state, ev.to_state, ev.verdict], ['removed', 'still_listed', 'listed']);
  assert.equal(w.state.cases[0].state, 'submitting');
  assert.equal(w.state.cases[0].attempts, 1);
});

test('three consecutive inconclusive re-checks land in human_required: not removed, and not an endless loop', async () => {
  const w = world([caseRow('a')], ONE_SIGNAL);
  const seen = [];
  for (const when of ['2026-01-15T06:00:00.000Z', '2026-01-31T06:00:00.000Z', '2026-02-28T06:00:00.000Z']) {
    await runDueRechecks({ now: new Date(when), ports: w.ports });
    seen.push([w.state.cases[0].state, w.state.cases[0].attempts]);
  }
  assert.deepEqual(seen, [['recheck_due', 1], ['recheck_due', 2], ['human_required', 3]]);
  assert.equal(w.state.cases[0].next_check_at, null, 'a person moves it now: no schedule');
  assert.ok(![...w.state.events.values()].some((e) => e.to_state === 'removed' || e.verdict === 'removed'));
  assert.equal(w.state.events.size, 3);
  // the loop is over: a fourth run picks nothing up and fetches nothing
  const fetches = w.state.fetches;
  const later = await runDueRechecks({ now: new Date('2027-01-01T00:00:00.000Z'), ports: w.ports });
  assert.equal(later.examined, 0);
  assert.equal(w.state.fetches, fetches);
});

test('still_listed retries exactly three times (submitting, attempts 1 to 3), then human_required', async () => {
  const w = world([caseRow('a')], CONFLICT);
  let when = new Date('2026-01-15T06:00:00.000Z');
  let retries = 0;
  for (let round = 0; round < 6; round++) {
    await runDueRechecks({ now: when, ports: w.ports });
    const c = w.state.cases[0];
    if (c.state === 'human_required') break;
    assert.equal(c.state, 'submitting', `round ${round}`);
    retries++;
    // the submit step (not this run) files the request again and schedules the next slot; stand in for it
    c.state = 'submitted';
    c.next_check_at = new Date(when.getTime() + 86_400_000).toISOString();
    when = new Date(c.next_check_at);
  }
  assert.equal(retries, 3, 'exactly three re-filings');
  assert.equal(w.state.cases[0].state, 'human_required');
  assert.equal(w.state.cases[0].attempts, 3);
  assert.equal(w.state.cases[0].next_check_at, null);
});

test('inconclusive then conclusive: the budget is shared, a clean check resets it', async () => {
  const w = world([caseRow('a')], ONE_SIGNAL);
  await runDueRechecks({ now: NOW, ports: w.ports });
  assert.equal(w.state.cases[0].attempts, 1);
  w.state.page = REMOVED;
  await runDueRechecks({ now: new Date('2026-01-31T06:00:00.000Z'), ports: w.ports });
  assert.deepEqual([w.state.cases[0].state, w.state.cases[0].attempts], ['removed', 0]);
});

test('a crash after the event of a re-filing check is resumed to the same submitting patch, attempts included', async () => {
  const w = world([caseRow('a', { attempts: 1 })], CONFLICT, { failUpdateOnce: true });
  await runDueRechecks({ now: NOW, ports: w.ports });
  assert.equal(w.state.cases[0].state, 'submitted'); // the update was lost
  const r = await runDueRechecks({ now: NOW, ports: w.ports });
  assert.equal(r.resumed, 1);
  assert.equal(w.state.fetches, 1);
  assert.deepEqual([w.state.cases[0].state, w.state.cases[0].attempts], ['submitting', 2]);
});

test('a closed case (is_open = false) is skipped and nothing is fetched', async () => {
  const w = world([caseRow('a', { is_open: false })], REMOVED);
  const r = await runDueRechecks({ now: NOW, ports: w.ports });
  assert.equal(r.skipped_closed, 1);
  assert.equal(w.state.fetches, 0);
  assert.equal(w.state.events.size, 0);
});

test('the scheduler never writes is_open or the closure columns, whatever the verdict', async () => {
  const patches = [];
  for (const [page, extra] of [[REMOVED, {}], [ONE_SIGNAL, {}], [CONFLICT, {}], [CONFLICT, { attempts: 3 }], [ONE_SIGNAL, { attempts: 2 }], [REMOVED, { state: 'removed' }]]) {
    const w = world([caseRow('a', extra)], page);
    const real = w.ports.updateCase;
    w.ports.updateCase = async (id, patch) => { patches.push(patch); return real(id, patch); };
    await runDueRechecks({ now: NOW, ports: w.ports });
  }
  assert.ok(patches.length >= 6);
  for (const p of patches) for (const k of Object.keys(p)) assert.ok(!/^(is_open|closed_at|closed_reason)$/.test(k), `patch writes ${k}`);
});
