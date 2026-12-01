// MPC-11671: the receipt page route. node --test, no network: the database is a recorder returning scripted rows; the signing key and tokens are real.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import worker, { routeReceipt, receiptToken, receiptTokenValid } from '../index.js';

const CASE = '11671000-0000-0000-0000-0000000000c1';
const OTHER = '11671000-0000-0000-0000-0000000000c2';
const EV1 = '11671000-0000-0000-0000-0000000000e1';
const SECRET = 'receipt-token-secret-for-tests-0123456789';
const ON = {
  REMOVAL_ENABLED: 'true', RECEIPT_TOKEN_SECRET: SECRET, REPORT_SIGNING_KEY: Buffer.from(randomBytes(32)).toString('base64'),
  SUPABASE_URL: 'https://proj.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service-key',
};
const NOW = new Date('2026-01-16T00:00:00.000Z');

const ev = (check_index, to_state, outcome, reason_code, evidence_ids, created_at, from_state = 'submitted') => ({ case_id: CASE, check_index, from_state, to_state, recipe_id: 'spokeo', recipe_version: 1, evidence_ids, outcome, reason_code, created_at });
const SUBMITTED = ev(null, 'submitted', null, null, [], '2026-01-01T00:00:00.000Z', 'submitting');
const EVIDENCE = [{ id: EV1, case_id: CASE, check_index: 1, phase: 'after', kind: 'screenshot', r2_key: null, sha256: 'a'.repeat(64), http_status: 200, captured_at: '2026-01-15T06:00:00.000Z', missing_reason: 'r2_not_provisioned', source_url: 'https://www.spokeo.com/jane-doe/123' }];
const UNKNOWN_EVENTS = [SUBMITTED, ev(1, 'recheck_due', 'unknown', null, [EV1], '2026-01-15T06:00:00.000Z')];
const REMOVED_EVENTS = [SUBMITTED, ev(1, 'removed', 'removed', 'page_content+search_result', [EV1], '2026-01-15T06:00:00.000Z')];

function db({ events = UNKNOWN_EVENTS, evidence = EVIDENCE, status = 200 } = {}) {
  const calls = [];
  const fetchImpl = async (url) => {
    const u = new URL(String(url));
    calls.push({ table: u.pathname.split('/').pop(), query: u.searchParams });
    if (status !== 200) return new Response('{"message":"jane@example.test violates something"}', { status });
    return new Response(JSON.stringify(u.pathname.endsWith('removal_events') ? events : evidence), { status: 200 });
  };
  return { calls, fetchImpl };
}
const get = (path) => new Request(`https://removal.test${path}`);
const link = async (caseId = CASE) => `/receipt/${caseId}.${await receiptToken(SECRET, caseId)}`;

test('a valid link renders the signed receipt for that case: unconfirmed, signature intact, and the word removed appears nowhere', async () => {
  const d = db();
  const res = await routeReceipt(get(await link()), ON, { fetchImpl: d.fetchImpl, now: NOW });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.match(res.headers.get('x-robots-tag'), /noindex/);
  const html = await res.text();
  assert.match(html, /unconfirmed/i);
  assert.match(html, /Signature: intact/);
  assert.match(html, /jane-doe\/123/);
  assert.doesNotMatch(html, /removed/i);
  assert.deepEqual(d.calls.map((c) => c.table), ['removal_events', 'removal_evidence']);
  assert.equal(d.calls[0].query.get('case_id'), `eq.${CASE}`);
});

test('a case whose latest check named both signals prints the removal statement', async () => {
  const res = await routeReceipt(get(await link()), ON, { fetchImpl: db({ events: REMOVED_EVENTS }).fetchImpl, now: NOW });
  assert.equal(res.status, 200);
  assert.match(await res.text(), /removed/i);
});

test('every refusal is the same 404, and a bad token never reaches the database', async () => {
  const good = await link();
  const wrongCaseToken = `/receipt/${CASE}.${await receiptToken(SECRET, OTHER)}`;
  const otherSecret = `/receipt/${CASE}.${await receiptToken('another-secret-value-0123456789abcd', CASE)}`;
  const bad = [wrongCaseToken, otherSecret, `/receipt/${CASE}.${'A'.repeat(43)}`, `/receipt/${CASE}.short`, `/receipt/not-a-uuid.${'A'.repeat(43)}`, '/receipt/', '/receipt', `${good}/extra`, `${good}?x=1&y`.replace('?x=1&y', '/')];
  const d = db();
  let first;
  for (const p of bad) {
    const res = await routeReceipt(get(p), ON, { fetchImpl: d.fetchImpl, now: NOW });
    assert.equal(res.status, 404, p);
    const body = await res.text();
    first ??= { body, ct: res.headers.get('content-type') };
    assert.deepEqual({ body, ct: res.headers.get('content-type') }, first, p);
  }
  assert.equal(d.calls.length, 0, 'no database call for a bad token');
  // an unknown case with a valid token looks the same
  const unknown = await routeReceipt(get(good), ON, { fetchImpl: db({ events: [] }).fetchImpl, now: NOW });
  assert.equal(unknown.status, 404);
  assert.equal(await unknown.text(), first.body);
});

test('closed unless the engine is on and every secret is set', async () => {
  const path = await link();
  for (const env of [
    { ...ON, REMOVAL_ENABLED: undefined }, { ...ON, REMOVAL_ENABLED: 'false' }, { ...ON, REMOVAL_ENABLED: 'TRUE' },
    { ...ON, RECEIPT_TOKEN_SECRET: undefined }, { ...ON, REPORT_SIGNING_KEY: undefined }, { ...ON, SUPABASE_URL: undefined }, { ...ON, SUPABASE_SERVICE_ROLE_KEY: undefined },
  ]) {
    const d = db();
    assert.equal((await routeReceipt(get(path), env, { fetchImpl: d.fetchImpl })).status, 404);
    assert.equal(d.calls.length, 0);
  }
});

test('only GET: anything else on /receipt/ is 405', async () => {
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
    assert.equal((await routeReceipt(new Request(`https://removal.test${await link()}`, { method }), ON, { fetchImpl: db().fetchImpl })).status, 405, method);
  }
});

test('a database failure for a valid link is a generic 503 that leaks nothing', async () => {
  const res = await routeReceipt(get(await link()), ON, { fetchImpl: db({ status: 500 }).fetchImpl });
  assert.equal(res.status, 503);
  const body = await res.text();
  assert.equal(body, 'Unavailable');
  assert.ok(!body.includes('jane'));
});

test('tables that do not line up (an event names evidence that is not there) show nothing, not a guess', async () => {
  const res = await routeReceipt(get(await link()), ON, { fetchImpl: db({ evidence: [] }).fetchImpl, now: NOW });
  assert.equal(res.status, 404);
});

test('tokens: deterministic, per case, constant-time check, malformed input is just false', async () => {
  const t = await receiptToken(SECRET, CASE);
  assert.equal(t, await receiptToken(SECRET, CASE));
  assert.match(t, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(t, await receiptToken(SECRET, OTHER));
  assert.equal(await receiptTokenValid(SECRET, CASE, t), true);
  assert.equal(await receiptTokenValid(SECRET, OTHER, t), false);
  for (const bad of ['', 'x', '!!!', t.slice(1), `${t}A`]) assert.equal(await receiptTokenValid(SECRET, CASE, bad), false, bad);
  await assert.rejects(receiptToken('', CASE));
});

test('the Worker: other paths are 404 "not live", /receipt/ goes to the route, and a request with nothing configured is 404', async () => {
  assert.equal((await worker.fetch(get('/'), ON)).status, 404);
  assert.equal(await (await worker.fetch(get('/anything'), ON)).text(), 'mpt-removal is not live');
  assert.equal((await worker.fetch(get(await link()), {})).status, 404);
  assert.equal((await worker.fetch(get(await link()), undefined)).status, 404);
});
