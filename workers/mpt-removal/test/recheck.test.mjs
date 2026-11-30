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

test('conflict (one signal gone, the other still listing) -> still_listed', () => {
  assert.equal(applyVerdict('submitted', { verdict: 'listed', signals: [] }), 'still_listed');
  assert.equal(applyVerdict('still_listed', { verdict: 'listed', signals: [] }), 'still_listed');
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

test('two signals agree -> the case is removed, the event names both signals, and it is re-checked at T+30 (decision 7: removed is not closure)', async () => {
  const w = world([caseRow('a')], REMOVED);
  await runDueRechecks({ now: NOW, ports: w.ports });
  const ev = w.state.events.get(checkEventKey('a', 1));
  assert.equal(ev.verdict, 'removed');
  assert.deepEqual([...ev.signals].sort(), ['page_content', 'search_result']);
  assert.equal(ev.from_state, 'submitted');
  assert.equal(w.state.cases[0].state, 'removed');
  assert.equal(w.state.cases[0].next_check_at, '2026-01-31T00:00:00.000Z');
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

test('conflict -> still_listed, and it is re-checked on schedule', async () => {
  const w = world([caseRow('a')], CONFLICT);
  await runDueRechecks({ now: NOW, ports: w.ports });
  assert.equal(w.state.events.get(checkEventKey('a', 1)).verdict, 'listed');
  assert.equal(w.state.cases[0].state, 'still_listed');
  assert.equal(w.state.cases[0].next_check_at, '2026-01-31T00:00:00.000Z');
  w.state.page = REMOVED; // the listing came down by T+30
  await runDueRechecks({ now: new Date('2026-01-31T01:00:00.000Z'), ports: w.ports });
  assert.equal(w.state.cases[0].state, 'removed'); // still_listed -> recheck_due -> removed, as the state table requires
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

test('a failed or timed-out FETCH is an unknown check (recorded, case stays due, never removed); an unregistered recipe is an error that records nothing', async () => {
  const w = world([caseRow('a'), caseRow('b', { recipe_id: 'not-a-recipe' })], REMOVED);
  w.ports.fetchPage = async (c) => { if (c.case_id === 'a') throw new TypeError('https://broker.test/?token=abc'); return { page: REMOVED, person: PERSON, artifacts: [] }; };
  const r = await runDueRechecks({ now: NOW, ports: w.ports });
  assert.equal(r.errors, 1); // only the unregistered recipe
  assert.equal(r.checked, 1);
  assert.deepEqual([...w.state.events.keys()], [checkEventKey('a', 1)]);
  const ev = w.state.events.get(checkEventKey('a', 1));
  assert.equal(ev.verdict, 'unknown');
  assert.deepEqual(ev.signals, []);
  assert.equal(ev.to_state, 'recheck_due');
  assert.deepEqual(w.state.cases.map((c) => c.state), ['recheck_due', 'submitted']);
  assert.equal(w.state.cases[0].last_error, 'TypeError'); // the error NAME only, never the text with the URL and token
  assert.equal(w.state.cases[1].last_error, 'recipe_not_registered');
  assert.equal(r.results[0].fetch_failed, 'TypeError');
  const [row] = [...w.state.evidence.values()];
  assert.equal(row.missing_reason, EVIDENCE_REASON.CAPTURE_FAILED); // the failure is on record as evidence, not dropped
  assert.deepEqual(ev.evidence_ids, [row.id]);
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
