// MPC-11671: the row mapper and a full re-check run over in-memory tables that enforce the same rules as the SQL
// (migrations 20261129040000 and 20261129060000). node --test, no network, no database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { eventToRow, rowToEvent, evidenceToRow, rowToEvidence, rowToCase, casePatchToRow } from '../lib/rows.js';
import { storeEvidence } from '../lib/evidence.js';
import { runDueRechecks, RECHECKABLE_STATES } from '../lib/recheck.js';
import { buildReceipt, receiptStatus } from '../lib/receipt.js';
import { PERSON, json } from './helpers.mjs';

const CASE = '11671000-0000-0000-0000-0000000000c1';
const PNG = new Uint8Array([137, 80, 78, 71, 1]);

test('an event maps to removal_events columns and back, signals included', () => {
  const ev = { event_key: `${CASE}:check:1`, case_id: CASE, check_index: 1, checked_at: '2026-01-15T06:00:00.000Z', recipe_version: 1, from_state: 'submitted', to_state: 'removed', verdict: 'removed', signals: ['search_result', 'page_content'] };
  const row = eventToRow(ev);
  assert.deepEqual(Object.keys(row).sort(), ['case_id', 'check_index', 'from_state', 'outcome', 'reason_code', 'recipe_version', 'to_state']);
  assert.equal(row.outcome, 'removed');
  assert.equal(row.reason_code, 'page_content+search_result'); // sorted, so the same signals always give the same code
  assert.ok(row.reason_code.length <= 80 && row.outcome.length <= 40);
  const back = rowToEvent({ ...row, created_at: new Date('2026-01-15T06:00:00.000Z') });
  assert.deepEqual({ ...back, event_key: undefined }, { ...ev, signals: ['page_content', 'search_result'], event_key: undefined });
  assert.equal(back.event_key, ev.event_key);
  // an unknown verdict has no signals
  const unk = eventToRow({ ...ev, verdict: 'unknown', signals: [], to_state: 'recheck_due' });
  assert.equal(unk.reason_code, null);
  assert.deepEqual(rowToEvent({ ...unk, created_at: '2026-01-15T06:00:00.000Z' }).signals, []);
});

test('evidence rows map to removal_evidence columns and back, and every row is stored or says why', async () => {
  const base = { caseId: CASE, checkIndex: 1, phase: 'after', artifact: 'screenshot', httpStatus: 200, capturedAt: '2026-01-15T06:00:00.000Z' };
  const stored = await storeEvidence({ ...base, bucket: { put: async () => {} }, bytes: PNG });
  const noR2 = await storeEvidence({ ...base, artifact: 'html', bucket: null, bytes: '<html/>' });
  const failed = await storeEvidence({ ...base, bucket: null, bytes: null, httpStatus: null });
  for (const r of [stored, noR2, failed]) {
    const row = evidenceToRow(r);
    assert.ok(row.r2_key !== null || row.missing_reason !== null, 'the table refuses a row with neither');
    assert.ok(row.sha256 === null || /^[0-9a-f]{64}$/.test(row.sha256));
    assert.deepEqual(rowToEvidence(row), { ...r, case_id: CASE });
  }
  assert.equal(evidenceToRow(noR2).kind, 'html');
  assert.equal(evidenceToRow(noR2).missing_reason, 'r2_not_provisioned');
  assert.equal(evidenceToRow(failed).sha256, null);
});

test('a case is built from its task row and its events: submitted_at and checks_done are derived', () => {
  const task = { case_id: CASE, state: 'recheck_due', recipe_id: 'spokeo', recipe_version: 1, listing_url: 'https://x.test/a', broker_name: 'Spokeo', next_check_at: '2026-01-31T00:00:00.000Z' };
  const events = [
    { case_id: CASE, to_state: 'submitting', created_at: '2025-12-31T00:00:00.000Z', check_index: null },
    { case_id: CASE, to_state: 'submitted', created_at: '2026-01-01T00:00:00.000Z', check_index: null },
    { case_id: CASE, to_state: 'recheck_due', created_at: '2026-01-15T06:00:00.000Z', check_index: 1 },
  ];
  const c = rowToCase(task, events);
  assert.equal(c.submitted_at, '2026-01-01T00:00:00.000Z');
  assert.equal(c.checks_done, 1);
  assert.equal(rowToCase(task, []).checks_done, 0);
  assert.equal(rowToCase(task, []).submitted_at, null);
  assert.deepEqual(casePatchToRow({ state: 'removed', checks_done: 3, last_checked_at: 'x', next_check_at: null, last_error: null }), { state: 'removed', next_check_at: null, last_error: null });
});

test('attempts and is_open are read from the task row; only attempts is written back, and the closure columns never are', () => {
  const task = { case_id: CASE, state: 'recheck_due', recipe_id: 'spokeo', next_check_at: null, attempts: 2, is_open: true };
  assert.deepEqual([rowToCase(task, []).attempts, rowToCase(task, []).is_open], [2, true]);
  assert.equal(rowToCase({ ...task, is_open: false }, []).is_open, false);
  assert.deepEqual([rowToCase({ ...task, attempts: undefined, is_open: undefined }, []).attempts, rowToCase({ ...task, attempts: undefined, is_open: undefined }, []).is_open], [0, true]); // an older select is open, with no attempts
  assert.deepEqual(casePatchToRow({ state: 'human_required', attempts: 3, is_open: false, closed_at: 'x', closed_reason: 'cancelled' }), { state: 'human_required', attempts: 3 });
});

// ---- in-memory tables with the same rules as the SQL ----
function tables(taskRows, seedEvents) {
  const t = { tasks: structuredClone(taskRows), events: structuredClone(seedEvents), evidence: [], fetches: 0, refused: [] };
  const insertEvent = (row) => {
    if (row.check_index !== null && t.events.some((e) => e.case_id === row.case_id && e.check_index === row.check_index)) return false; // unique (case_id, check_index)
    t.events.push({ ...row, created_at: new Date(t.now).toISOString() });
    return true;
  };
  const insertEvidence = (row) => {
    if (row.r2_key === null && row.missing_reason === null) { t.refused.push(row); throw new Error('23514 stored_or_reason'); }
    if (row.sha256 !== null && !/^[0-9a-f]{64}$/.test(row.sha256)) throw new Error('23514 sha256');
    if (t.evidence.some((e) => e.case_id === row.case_id && e.check_index === row.check_index && e.phase === row.phase && e.kind === row.kind)) return false; // unique capture
    t.evidence.push(row);
    return true;
  };
  const ports = {
    listDue: async (nowIso) => t.tasks.filter((r) => RECHECKABLE_STATES.includes(r.state) && r.next_check_at && r.next_check_at <= nowIso).map((r) => rowToCase(r, t.events.filter((e) => e.case_id === r.case_id))),
    fetchPage: async () => { t.fetches++; return { page: t.page, person: PERSON, artifacts: [{ phase: 'after', artifact: 'screenshot', bytes: PNG, httpStatus: 404 }, { phase: 'after', artifact: 'html', bytes: '', httpStatus: 404 }] }; },
    findEvent: async (key) => { const [cid, , idx] = key.split(':'); const r = t.events.find((e) => e.case_id === cid && e.check_index === Number(idx)); return r ? rowToEvent(r) : null; },
    storeEvidence: async (r) => { insertEvidence(evidenceToRow(r)); },
    evidenceBucket: null,
    recordEvent: async (ev) => {
      const inserted = insertEvent(eventToRow(ev));
      return { inserted, event: rowToEvent(t.events.find((e) => e.case_id === ev.case_id && e.check_index === ev.check_index)) };
    },
    updateCase: async (id, patch) => { Object.assign(t.tasks.find((r) => r.case_id === id), casePatchToRow(patch)); },
  };
  return { t, ports };
}
const TASK = { case_id: CASE, state: 'submitted', recipe_id: 'spokeo', recipe_version: 1, listing_url: 'https://x.test/a', broker_name: 'Spokeo', next_check_at: '2026-01-15T00:00:00.000Z' };
const SEED = [{ case_id: CASE, from_state: 'submitting', to_state: 'submitted', check_index: null, created_at: '2026-01-01T00:00:00.000Z' }];
const NOW = new Date('2026-01-15T06:00:00.000Z');

test('a run over tables that enforce the SQL rules writes one event and one evidence row per capture, and a second run writes nothing', async () => {
  const { t, ports } = tables([TASK], SEED);
  t.now = NOW.getTime();
  t.page = { status: 404, html: '', search: json('spokeo-search-empty.json') };
  const first = await runDueRechecks({ now: NOW, ports });
  assert.equal(first.errors, 0);
  const second = await runDueRechecks({ now: NOW, ports });
  assert.equal(second.examined, 0);
  assert.equal(t.events.filter((e) => e.check_index === 1).length, 1);
  assert.equal(t.evidence.length, 2);
  assert.equal(t.refused.length, 0);
  assert.ok(t.evidence.every((e) => e.r2_key === null && e.missing_reason === 'r2_not_provisioned' && /^[0-9a-f]{64}$/.test(e.sha256)));
  assert.deepEqual({ state: t.tasks[0].state, next: t.tasks[0].next_check_at, attempts: t.tasks[0].attempts }, { state: 'removed', next: '2026-01-31T00:00:00.000Z', attempts: 0 }); // removed is re-checked at T+30
  const ev = rowToEvent(t.events.find((e) => e.check_index === 1));
  assert.deepEqual([ev.verdict, ev.signals], ['removed', ['page_content', 'search_result']]);
  // and the receipt built from those rows says verified clean, with dates, because the stored event names both signals
  const receipt = buildReceipt({ caseRow: { ...t.tasks[0], submitted_at: '2026-01-01T00:00:00.000Z' }, checks: [ev], evidence: t.evidence.map(rowToEvidence) });
  assert.equal(receipt.status, 'verified_clean');
  assert.equal(receipt.headline, 'removed on 15 Jan 2026 · last verified clean 15 Jan 2026 · next check 31 Jan 2026');
});

test('a crash after the event is written is resumed from the stored row, with the schedule anchored on the derived submitted_at', async () => {
  const { t, ports } = tables([TASK], SEED);
  t.now = NOW.getTime();
  t.page = { status: 404, html: '' }; // one signal only
  const realUpdate = ports.updateCase;
  let failed = false;
  ports.updateCase = async (id, patch) => { if (!failed && 'state' in patch) { failed = true; throw new Error('db down'); } return realUpdate(id, patch); };
  await runDueRechecks({ now: NOW, ports });
  assert.equal(t.events.filter((e) => e.check_index === 1).length, 1);
  const r = await runDueRechecks({ now: NOW, ports });
  assert.equal(r.resumed, 1);
  assert.equal(t.fetches, 1);
  assert.equal(t.events.filter((e) => e.check_index === 1).length, 1);
  assert.equal(t.tasks[0].state, 'recheck_due'); // unknown: not removed
  assert.equal(t.tasks[0].next_check_at, '2026-01-31T00:00:00.000Z'); // T+30 from the submitted event, not from the check
  const receipt = buildReceipt({ caseRow: { ...t.tasks[0], submitted_at: '2026-01-01T00:00:00.000Z' }, checks: [rowToEvent(t.events.find((e) => e.check_index === 1))], evidence: t.evidence.map(rowToEvidence) });
  assert.equal(receipt.status, 'unconfirmed');
  assert.equal(receiptStatus({ state: 'removed' }, [rowToEvent(t.events.find((e) => e.check_index === 1))]), 'unconfirmed');
});
