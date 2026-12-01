// MPC-11670: discovery for one case. Fakes only: a scripted PostgREST and scripted ports. No network, no key.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadDiscoveryInput, runDiscoveryForCase } from '../lib/discoveryCase.js';
import { makeMonthlyBudget, monthKey } from '../lib/budget.js';

const ENV = { SUPABASE_URL: 'https://proj.supabase.co/', SUPABASE_SERVICE_ROLE_KEY: 'service-key-xyz' };
const CASE = '11670000-0000-4000-8000-0000000000c1';
const USER = '11670000-0000-4000-8000-0000000000a1';
const URL1 = 'https://www.spokeo.com/jane-testperson/IL/Springfield/abc';
const TASK = { case_id: CASE, user_id: USER, state: 'discovering', recipe_id: 'spokeo', listing_url: null, subject_city: 'Springfield' };
const AUTH = [{ case_id: null, scope: 'discovery', signed_at: '2026-12-01T00:00:00Z' }];

const fake = (script) => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(String(url));
    calls.push({ method: init.method ?? 'GET', path: u.pathname, search: decodeURIComponent(u.search) });
    const body = script(u.pathname);
    return new Response(JSON.stringify(body), { status: 200 });
  };
  return { calls, fetchImpl };
};
const mem = (start = 0) => { const s = { [monthKey(new Date())]: start }; return makeMonthlyBudget({ load: async (m) => s[m] ?? 0, save: async (m, n) => { s[m] = n; } }); };
const ports = (over = {}) => ({
  task: TASK, authorisations: AUTH, budget: mem(),
  search: async () => ({ ok: true, results: [{ url: URL1 }] }),
  fetchPage: async () => ({ status: 200, html: '' }), ...over,
});

test('load: reads the case and this person\'s authorisations (this case or all cases), GET only, scoped to the case\'s user', async () => {
  const f = fake((p) => (p.endsWith('removal_tasks') ? [TASK] : [AUTH[0]]));
  const r = await loadDiscoveryInput(ENV, CASE, f.fetchImpl);
  assert.deepEqual(r.task, TASK);
  assert.deepEqual(r.authorisations, AUTH);
  assert.deepEqual(f.calls.map((c) => c.method), ['GET', 'GET']);
  assert.match(f.calls[0].search, new RegExp(`case_id=eq\\.${CASE}`));
  assert.match(f.calls[1].search, new RegExp(`user_id=eq\\.${USER}`));
  assert.match(f.calls[1].search, /or=\(case_id\.eq\..*,case_id\.is\.null\)/);
  assert.equal(f.calls[0].search.includes('email'), false, 'the email hash is not read');
});

test('load: a malformed case id never reaches the database; an unknown case is null', async () => {
  const f = fake(() => []);
  for (const bad of ['x', "1' or 1=1", `${CASE},case_id.neq.${CASE}`, undefined, 7]) assert.equal(await loadDiscoveryInput(ENV, bad, f.fetchImpl), null);
  assert.equal(f.calls.length, 0);
  assert.equal(await loadDiscoveryInput(ENV, CASE, fake(() => []).fetchImpl), null);
});

test('run: with no name stored on the case, every discovering case is refused, with no search and no page fetch, even with consent and a stale name on the row', async () => {
  for (const task of [TASK, { ...TASK, subject_name: 'Jane Testperson' }, { ...TASK, subject_city: null }, { ...TASK, recipe_id: 'nope' }]) {
    let n = 0;
    const r = await runDiscoveryForCase(ports({ task, search: async () => { n++; return { ok: true, results: [{ url: URL1 }] }; }, fetchPage: async () => { n++; return { status: 200, html: '' }; } }));
    assert.deepEqual(r, { ok: false, refused: 'subject_missing' });
    assert.equal(n, 0);
  }
});

test('run: refuses a case that is not in discovering', async () => {
  for (const task of [{ ...TASK, state: 'found' }, { ...TASK, state: 'queued' }, null]) {
    assert.deepEqual(await runDiscoveryForCase(ports({ task })), { ok: false, refused: 'case_not_discovering' });
  }
});
