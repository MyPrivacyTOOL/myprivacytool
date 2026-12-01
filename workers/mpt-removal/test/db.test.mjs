// MPC-11671: the database ports over PostgREST. node --test, no network: a fake fetch records every request and returns scripted rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makePorts, removalDb } from '../lib/db.js';

const ENV = { SUPABASE_URL: 'https://proj.supabase.co/', SUPABASE_SERVICE_ROLE_KEY: 'service-key-xyz', EVIDENCE: undefined };
const CASE = '11671000-0000-0000-0000-0000000000c1';

function fake(script) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(String(url));
    const call = { method: init.method ?? 'GET', path: u.pathname, query: u.searchParams, search: u.search, headers: init.headers ?? {}, body: init.body ? JSON.parse(init.body) : undefined };
    calls.push(call);
    const r = script(call, calls.length);
    const status = r.status ?? 200;
    return new Response(status === 204 ? null : r.body === undefined ? '' : JSON.stringify(r.body), { status });
  };
  return { calls, fetchImpl };
}
const ports = (f, extra = {}) => makePorts(ENV, { fetchImpl: f.fetchImpl, fetchPage: async () => ({}), ...extra });

test('every request goes to the project REST URL with the service key, and a trailing slash in SUPABASE_URL is harmless', async () => {
  const f = fake(() => ({ body: [] }));
  await ports(f).listDue('2026-02-01T00:00:00.000Z', 20);
  const c = f.calls[0];
  assert.equal(new URL(`https://proj.supabase.co${c.path}`).pathname, '/rest/v1/removal_tasks');
  assert.equal(c.headers.apikey, 'service-key-xyz');
  assert.equal(c.headers.Authorization, 'Bearer service-key-xyz');
});

test('listDue: open cases only, in a checkable state (removed included), due now, oldest first; submitted_at and checks_done come from the event log', async () => {
  const f = fake((c) => c.path.endsWith('removal_tasks')
    ? { body: [{ case_id: CASE, state: 'recheck_due', recipe_id: 'spokeo', recipe_version: 1, listing_url: 'https://x.test/a', broker_name: 'Spokeo', next_check_at: '2026-01-31T00:00:00.000Z', attempts: 0 }] }
    : { body: [
      { case_id: CASE, check_index: null, to_state: 'submitted', outcome: null, created_at: '2026-01-01T00:00:00.000Z' },
      { case_id: CASE, check_index: 1, to_state: 'recheck_due', outcome: 'unknown', created_at: '2026-01-15T06:00:00.000Z' },
    ] });
  const due = await ports(f).listDue('2026-02-01T00:00:00.000Z', 7);
  const t = f.calls[0].query;
  assert.equal(t.get('is_open'), 'eq.true');
  assert.equal(t.get('state'), 'in.(submitted,recheck_due,still_listed,removed)');
  assert.equal(t.get('next_check_at'), 'lte.2026-02-01T00:00:00.000Z');
  assert.equal(t.get('order'), 'next_check_at.asc');
  assert.equal(t.get('limit'), '7');
  assert.equal(f.calls[1].query.get('case_id'), `in.(${CASE})`);
  assert.equal(due.length, 1);
  assert.equal(due[0].submitted_at, '2026-01-01T00:00:00.000Z');
  assert.equal(due[0].checks_done, 1);
  assert.equal(due[0].unknown_streak, 1);
});

test('listDue with nothing due makes one request and returns an empty list', async () => {
  const f = fake(() => ({ body: [] }));
  assert.deepEqual(await ports(f).listDue('2026-02-01T00:00:00.000Z', 20), []);
  assert.equal(f.calls.length, 1);
});

test('recordEvent is a plain insert: no resolution preference and no on_conflict list (a partial unique index cannot be named there)', async () => {
  const f = fake(() => ({ status: 201, body: [{ case_id: CASE, check_index: 1, from_state: 'submitted', to_state: 'removed', outcome: 'removed', reason_code: 'page_content+search_result', recipe_id: 'spokeo', recipe_version: 1, evidence_ids: [], created_at: '2026-01-15T06:00:00.000Z' }] }));
  const r = await ports(f).recordEvent({ case_id: CASE, check_index: 1, from_state: 'submitted', to_state: 'removed', verdict: 'removed', signals: ['search_result', 'page_content'], recipe_id: 'spokeo', recipe_version: 1, evidence_ids: [] });
  const c = f.calls[0];
  assert.equal(c.method, 'POST');
  assert.equal(c.headers.Prefer, 'return=representation');
  assert.equal(c.query.get('on_conflict'), null);
  assert.equal(c.body.outcome, 'removed');
  assert.equal(c.body.reason_code, 'page_content+search_result');
  assert.equal(r.inserted, true);
  assert.equal(r.event.verdict, 'removed');
});

// What PostgREST answers when a plain insert hits a unique index (SQLSTATE 23505).
const CONFLICT = { status: 409, body: { code: '23505', message: 'duplicate key value violates unique constraint ... (jane@example.test)' } };
const EVENT = { case_id: CASE, check_index: 1, from_state: 'submitted', to_state: 'recheck_due', verdict: 'unknown', signals: [] };
const EVIDENCE_ROW = { id: 'ev-1', case_id: CASE, check_index: 1, phase: 'after', artifact: 'screenshot', r2_key: null, sha256: 'a'.repeat(64), http_status: 404, captured_at: '2026-01-15T06:00:00.000Z', missing_reason: 'r2_not_provisioned', source_url: 'https://x.test/a' };

test('recordEvent on a 409 reads the stored event back and says inserted:false', async () => {
  const f = fake((c) => c.method === 'POST' ? CONFLICT : { body: [{ case_id: CASE, check_index: 1, to_state: 'recheck_due', outcome: 'unknown', reason_code: null, evidence_ids: [], created_at: '2026-01-15T06:00:00.000Z' }] });
  const r = await ports(f).recordEvent(EVENT);
  assert.equal(r.inserted, false);
  assert.equal(r.event.to_state, 'recheck_due');
  assert.equal(r.event.checked_at, '2026-01-15T06:00:00.000Z');
  assert.deepEqual(f.calls.map((c) => c.method), ['POST', 'GET']);
  assert.equal(f.calls[1].query.get('case_id'), `eq.${CASE}`);
  assert.equal(f.calls[1].query.get('check_index'), 'eq.1');
});

test('recordEvent throws a code, not a silent success, if the event is neither inserted nor stored', async () => {
  for (const post of [{ status: 201, body: [] }, CONFLICT]) {
    const f = fake((c) => c.method === 'POST' ? post : { body: [] });
    await assert.rejects(ports(f).recordEvent(EVENT), (e) => e.code === 'event_not_stored' && !e.message.includes('jane'));
  }
});

test('storeEvidence on a 409 returns quietly after one request', async () => {
  const f = fake(() => CONFLICT);
  assert.equal(await ports(f).storeEvidence(EVIDENCE_ROW), undefined);
  assert.equal(f.calls.length, 1);
});

test('any other failed insert still throws the code only, never the body', async () => {
  for (const name of ['recordEvent', 'storeEvidence']) {
    const f = fake(() => ({ status: 500, body: { message: 'failing row contains (jane@example.test)' } }));
    await assert.rejects(ports(f)[name](name === 'recordEvent' ? EVENT : EVIDENCE_ROW),
      (e) => e.code === 'supabase_http_500' && e.message === 'supabase_http_500' && !JSON.stringify(e).includes('jane'));
    assert.equal(f.calls.length, 1);
  }
});

test('findEvent turns the run key into (case_id, check_index)', async () => {
  const f = fake(() => ({ body: [] }));
  assert.equal(await ports(f).findEvent(`${CASE}:check:3`), null);
  assert.equal(f.calls[0].query.get('case_id'), `eq.${CASE}`);
  assert.equal(f.calls[0].query.get('check_index'), 'eq.3');
});

test('storeEvidence is a plain insert, no on_conflict list, with the deterministic id and the kind column', async () => {
  const f = fake(() => ({ status: 201 }));
  await ports(f).storeEvidence(EVIDENCE_ROW);
  const c = f.calls[0];
  assert.equal(c.headers.Prefer, 'return=minimal');
  assert.equal(c.query.get('on_conflict'), null);
  assert.equal(c.body.id, 'ev-1');
  assert.equal(c.body.kind, 'screenshot');
  assert.equal(c.body.r2_key, null);
  assert.equal(c.body.missing_reason, 'r2_not_provisioned');
});

test('updateCase writes only real removal_tasks columns, and nothing at all when there are none', async () => {
  const f = fake(() => ({ status: 204 }));
  await ports(f).updateCase(CASE, { state: 'removed', checks_done: 3, last_checked_at: 'x', unknown_streak: 2, next_check_at: '2026-03-01T00:00:00.000Z', attempts: 0, last_error: null });
  assert.equal(f.calls[0].method, 'PATCH');
  assert.equal(f.calls[0].query.get('case_id'), `eq.${CASE}`);
  assert.deepEqual(Object.keys(f.calls[0].body).sort(), ['attempts', 'last_error', 'next_check_at', 'state']);
  await ports(f).updateCase(CASE, { checks_done: 1 });
  assert.equal(f.calls.length, 1);
});

test('a failed request throws a code only: the response body (which can echo a value) is never in the error', async () => {
  const f = fake(() => ({ status: 409, body: { message: 'duplicate key value violates ... (jane@example.test)' } }));
  await assert.rejects(ports(f).updateCase(CASE, { state: 'removed' }), (e) => e.code === 'supabase_http_409' && !JSON.stringify(e).includes('jane') && !e.message.includes('jane'));
});

test('health is derived from the event log: three unknown checks in a row disable that recipe version, a working one resets', async () => {
  const row = (outcome, i, v = 1) => ({ recipe_id: 'spokeo', recipe_version: v, outcome, created_at: `2026-01-0${i}T00:00:00.000Z` });
  // the query is newest first
  const f = fake(() => ({ body: [row('unknown', 5), row('unknown', 4), row('unknown', 3), row('listed', 2), row('unknown', 1)] }));
  const state = await ports(f).health.load();
  assert.equal(state['spokeo@1'].disabled, true);
  const g = fake(() => ({ body: [row('unknown', 3), row('removed', 2), row('unknown', 1)] }));
  assert.equal((await ports(g).health.load())['spokeo@1'].disabled, false);
  assert.equal(await ports(g).health.save({}), undefined);
});

test('R2 is bound only when the EVIDENCE binding exists', () => {
  assert.equal(makePorts(ENV, { fetchPage: async () => ({}) }).evidenceBucket, null);
  const bucket = { put: async () => {} };
  assert.equal(makePorts({ ...ENV, EVIDENCE: bucket }, { fetchPage: async () => ({}) }).evidenceBucket, bucket);
  assert.equal(typeof removalDb(ENV).call, 'function');
});

test('listDue selects the identifiers the case keeps (name, city, email hash), so a due case reaches the fetcher with a person to recognise', async () => {
  const f = fake((c) => c.path.endsWith('removal_tasks')
    ? { body: [{ case_id: CASE, state: 'submitted', recipe_id: 'spokeo', recipe_version: 1, listing_url: 'https://www.spokeo.com/x', next_check_at: '2026-01-15T00:00:00.000Z', attempts: 0, subject_name: 'Jane Testperson', subject_city: 'Springfield', subject_email_hash: 'a'.repeat(64) }] }
    : { body: [{ case_id: CASE, check_index: null, to_state: 'submitted', outcome: null, created_at: '2026-01-01T00:00:00.000Z' }] });
  const due = await ports(f).listDue('2026-02-01T00:00:00.000Z', 6);
  const cols = f.calls[0].query.get('select').split(',');
  for (const col of ['subject_name', 'subject_city', 'subject_email_hash']) assert.ok(cols.includes(col), col);
  assert.deepEqual(due[0].subject, { full_name: 'Jane Testperson', city: 'Springfield', email_hash: 'a'.repeat(64) });
});
