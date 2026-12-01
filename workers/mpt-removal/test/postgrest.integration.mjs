// MPC-11671: the re-check ports, the page fetcher and the receipt route against a REAL PostgREST on a throwaway Postgres built by supabase/tests/run.sh
// (workflow .github/workflows/removal-postgrest.yml). Not a *.test.mjs on purpose: test:workers:node must not pick it up. It skips itself unless REMOVAL_REST_URL is set.
//
// Why it exists: the unit tests use a fake fetch, and a fake cannot say what PostgREST does. The first version of lib/db.js assumed `resolution=ignore-duplicates` would
// ignore a repeat on the partial unique indexes; PostgREST targets the primary key instead and answers 409. Only a real PostgREST shows that.
//
// Env: REMOVAL_REST_URL (http://localhost:3000), REMOVAL_REST_JWT_SECRET (the PostgREST secret), PGURL (the throwaway database, for seeding and for reading rows back).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { runScheduled } from '../lib/scheduled.js';
import { makePorts, removalDb } from '../lib/db.js';
import { makeFetchPage } from '../lib/fetcher.js';
import { routeReceipt, receiptToken } from '../lib/receiptRoute.js';
import { evidenceToRow } from '../lib/rows.js';
import { json } from './helpers.mjs';

const REST = process.env.REMOVAL_REST_URL;
const SECRET = process.env.REMOVAL_REST_JWT_SECRET;
const PGURL = process.env.PGURL;
const t = REST && SECRET && PGURL ? test : test.skip;

const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
const jwt = () => { const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ role: 'service_role' })}`; return `${body}.${createHmac('sha256', SECRET ?? '').update(body).digest('base64url')}`; };

const psql = (sql) => execFileSync('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-At', PGURL, '-c', sql], { encoding: 'utf8' });
const rows = (sql) => JSON.parse(psql(`select coalesce(json_agg(t), '[]'::json) from (${sql}) t`));

const HOST = 'https://proj.supabase.co';
// The wrapper sees a registered host; the bytes go to the local PostgREST. Supabase's gateway serves PostgREST under /rest/v1; a bare PostgREST serves tables at the root, so the prefix is dropped.
const shim = (url, init) => fetch(String(url).replace(`${HOST}/rest/v1`, REST), init);
const ENV = { REMOVAL_ENABLED: 'true', SUPABASE_URL: HOST, SUPABASE_SERVICE_ROLE_KEY: REST ? jwt() : 'x', RECEIPT_TOKEN_SECRET: 'integration-receipt-token-secret-0123456789', REPORT_SIGNING_KEY: randomBytes(32).toString('base64') };

const C1 = '11671000-0000-0000-0000-00000000f001'; // both signals say gone
const C2 = '11671000-0000-0000-0000-00000000f002'; // the page is gone but the search signal is unavailable
const URL1 = 'https://www.spokeo.com/jane-testperson/123';
const URL2 = 'https://www.spokeo.com/joan-testperson/456';

function seed(caseId, n, url) {
  const hex = String(n).padStart(2, '0');
  psql(`
    insert into public.users (id, email) values ('11671000-0000-0000-0000-0000000000${hex}', 'removal.test+${hex}@example.test');
    insert into public.scans (id, user_id, email_scanned, source, report_sent_at, delivery_status, delivery_status_at)
      values ('11671000-0000-0000-0000-00000000a0${hex}', '11671000-0000-0000-0000-0000000000${hex}', 'scan.test+${hex}@example.test', 'web_scan', now(), 'delivered', now());
    insert into public.signals (id, scan_id, category, signal_type, severity, data_source)
      values ('11671000-0000-0000-0000-00000000b0${hex}', '11671000-0000-0000-0000-00000000a0${hex}', 'broker', 'synthetic', 'low', 'synthetic');
    insert into public.removal_tasks (id, case_id, user_id, signal_id, broker_name, state, recipe_id, recipe_version, listing_url, next_check_at, subject_city, subject_email_hash)
      values ('11671000-0000-0000-0000-00000000c0${hex}', '${caseId}', '11671000-0000-0000-0000-0000000000${hex}', '11671000-0000-0000-0000-00000000b0${hex}', 'Spokeo',
              'submitted', 'spokeo', 1, '${url}', now() - interval '1 hour', 'Springfield', repeat('a', 64));
    insert into public.removal_events (case_id, from_state, to_state, created_at) values ('${caseId}', 'submitting', 'submitted', now() - interval '15 days');`);
}

// Fake browser and search; everything between them and the tables is real: listDue, the fetcher, runVerify, the state machine, the ports, PostgREST, Postgres.
const browser = { fetchListing: async () => ({ status: 404, html: '', screenshot: new Uint8Array([137, 80, 78, 71, 13, 10]) }) };
const search = async (query) => (query.includes('Joan') ? { ok: false, results: [] } : json('spokeo-search-empty.json'));
const storedCaseFetch = makeFetchPage({ browser, search });
// MPC-11667h: no name is stored on a case, so the real fetcher refuses every stored case (asserted below). To keep exercising the tables, the state machine and the receipt end to
// end, this wrapper hands the fetcher a test-only name, standing in for a name source that does NOT exist today.
const TEST_NAMES = new Map();
const fetchPage = (c) => storedCaseFetch({ ...c, subject: { ...c.subject, full_name: TEST_NAMES.get(c.case_id) } });
const ports = () => makePorts(ENV, { fetchPage, fetchImpl: shim });
const db = () => removalDb(ENV, shim);

t('PostgREST serves the removal tables at the root path (a wrong path would 404 everything below, and several checks here would pass for the wrong reason)', async () => {
  const res = await shim(`${HOST}/rest/v1/removal_events?limit=1`, { headers: { apikey: ENV.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${ENV.SUPABASE_SERVICE_ROLE_KEY}` } });
  assert.equal(res.status, 200);
});

t('seed two submitted cases that carry their identifiers', () => {
  TEST_NAMES.set(C1, 'Jane Testperson').set(C2, 'Joan Testperson');
  seed(C1, 1, URL1);
  seed(C2, 2, URL2);
  assert.equal(rows(`select 1 from public.removal_tasks where case_id in ('${C1}','${C2}')`).length, 2);
});

t('listDue over PostgREST returns both due cases with city and hash only, which is not enough for the real fetcher', async () => {
  const due = (await ports().listDue(new Date().toISOString(), 20)).filter((c) => [C1, C2].includes(c.case_id));
  assert.equal(due.length, 2);
  const c1 = due.find((c) => c.case_id === C1);
  assert.equal(c1.state, 'submitted');
  assert.deepEqual(c1.subject, { city: 'Springfield', email_hash: 'a'.repeat(64) }); // no name column exists to read
  await assert.rejects(storedCaseFetch(c1), (e) => e.code === 'no_subject'); // what happens today: the check cannot recognise anyone
  assert.equal(c1.checks_done, 0);
  assert.ok(c1.submitted_at, 'submitted_at is derived from the event log');
});

t('one scheduled run checks both cases: removed needs both signals, an unavailable search is unknown', async () => {
  const out = await runScheduled(ENV, { fetchPage, fetchImpl: shim });
  assert.equal(out.ran, true);
  assert.equal(out.errors, 0, JSON.stringify(out));
  assert.ok(out.checked >= 2);
  const ev = rows(`select case_id, check_index, from_state, to_state, outcome, reason_code, recipe_id, recipe_version, evidence_ids, billable from public.removal_events where check_index is not null and case_id in ('${C1}','${C2}') order by case_id`);
  assert.equal(ev.length, 2);
  const [e1, e2] = ev;
  assert.deepEqual([e1.case_id, e1.check_index, e1.from_state, e1.to_state, e1.outcome, e1.reason_code, e1.recipe_id, e1.billable], [C1, 1, 'submitted', 'removed', 'removed', 'page_content+search_result', 'spokeo', true]);
  assert.deepEqual([e2.case_id, e2.to_state, e2.outcome, e2.reason_code, e2.billable], [C2, 'recheck_due', 'unknown', null, false]);
  assert.equal(e1.evidence_ids.length, 2);
});

t('evidence rows exist for both artifacts, say why they have no stored copy, and are the rows the event names', () => {
  for (const c of [C1, C2]) {
    const evd = rows(`select id, kind, phase, check_index, r2_key, sha256, http_status, missing_reason, source_url from public.removal_evidence where case_id = '${c}' order by kind`);
    assert.deepEqual(evd.map((r) => r.kind), ['html', 'screenshot']);
    for (const r of evd) {
      assert.equal(r.r2_key, null);
      assert.equal(r.missing_reason, 'r2_not_provisioned');
      assert.match(r.sha256 ?? '', /^[0-9a-f]{64}$/);
      assert.equal(r.http_status, 404);
      assert.equal(r.source_url, c === C1 ? URL1 : URL2);
    }
    const named = rows(`select evidence_ids from public.removal_events where case_id = '${c}' and check_index = 1`)[0].evidence_ids;
    assert.deepEqual([...named].sort(), evd.map((r) => r.id).sort());
  }
});

t('the cases moved, and the next check is in the future (a removed case is re-checked monthly)', () => {
  const tasks = rows(`select case_id, state, last_error, next_check_at > now() as later from public.removal_tasks where case_id in ('${C1}','${C2}') order by case_id`);
  assert.deepEqual(tasks.map((r) => [r.state, r.last_error, r.later]), [['removed', null, true], ['recheck_due', null, true]]);
});

t('a second run in the same window writes nothing', async () => {
  const before = rows(`select count(*)::int as n from public.removal_events where check_index is not null and case_id in ('${C1}','${C2}')`)[0].n;
  const out = await runScheduled(ENV, { fetchPage, fetchImpl: shim });
  assert.equal(out.ran, true);
  assert.equal(rows(`select count(*)::int as n from public.removal_events where check_index is not null and case_id in ('${C1}','${C2}')`)[0].n, before);
});

t('a repeated event or evidence insert hits the real partial unique indexes: PostgREST answers 409 and the ports treat it as already stored', async () => {
  const p = ports();
  const stored = await p.findEvent(`${C1}:check:1`);
  assert.equal(stored.verdict, 'removed');
  const again = await p.recordEvent({ ...stored, event_key: undefined });
  assert.equal(again.inserted, false);
  assert.equal(again.event.verdict, 'removed');
  const evRows = await db().call('removal_evidence', 'GET', `case_id=eq.${C1}&select=*`);
  assert.equal(evRows.length, 2);
  for (const r of evRows) await p.storeEvidence({ id: r.id, case_id: r.case_id, check_index: r.check_index, phase: r.phase, artifact: r.kind, r2_key: r.r2_key, sha256: r.sha256, http_status: r.http_status, captured_at: r.captured_at, missing_reason: r.missing_reason, source_url: r.source_url });
  assert.equal(rows(`select 1 from public.removal_events where check_index = 1 and case_id = '${C1}'`).length, 1);
  assert.equal(rows(`select 1 from public.removal_evidence where case_id = '${C1}'`).length, 2);
  // and the raw behaviour the ports rely on: a plain repeat IS a 409, not a silent skip
  await assert.rejects(db().call('removal_events', 'POST', '', { case_id: C1, check_index: 1, from_state: 'submitted', to_state: 'removed', outcome: 'removed', reason_code: 'page_content+search_result' }, 'return=minimal'), (e) => e.status === 409);
  assert.equal(typeof evidenceToRow, 'function');
});

t('the database, not the code, refuses a removal on one signal or a made-up outcome, through PostgREST', async () => {
  const bad = [
    { case_id: C2, check_index: 8, from_state: 'recheck_due', to_state: 'removed', outcome: 'removed', reason_code: 'page_content' },
    { case_id: C2, check_index: 9, from_state: 'recheck_due', to_state: 'recheck_due', outcome: 'gone', reason_code: null },
  ];
  for (const row of bad) await assert.rejects(db().call('removal_events', 'POST', '', row, 'return=minimal'), (e) => e.status === 400, JSON.stringify(row)); // 400 = a CHECK constraint refused it (not a 404 for a wrong path)
  assert.equal(rows(`select 1 from public.removal_events where case_id = '${C2}' and check_index in (8, 9)`).length, 0);
});

t('the receipt route over the same tables: removed case shows a signed receipt, unknown case does not say removed, a wrong token is a 404', async () => {
  const get = async (caseId, token) => routeReceipt(new Request(`https://removal.test/receipt/${caseId}.${token ?? await receiptToken(ENV.RECEIPT_TOKEN_SECRET, caseId)}`), ENV, { fetchImpl: shim });
  const r1 = await get(C1);
  assert.equal(r1.status, 200);
  const h1 = await r1.text();
  assert.match(h1, /Signature: intact/);
  assert.match(h1, /removed/i);
  const r2 = await get(C2);
  assert.equal(r2.status, 200);
  const h2 = await r2.text();
  assert.match(h2, /unconfirmed|could not get two independent signals/i);
  assert.doesNotMatch(h2, /removed/i);
  assert.equal((await get(C1, await receiptToken(ENV.RECEIPT_TOKEN_SECRET, C2))).status, 404);
});
