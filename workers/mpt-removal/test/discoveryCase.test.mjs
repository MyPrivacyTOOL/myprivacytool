// MPC-11670: discovery for one case. Fakes only: a scripted PostgREST and scripted ports. No network, no key.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadDiscoveryInput, runDiscoveryForCase } from '../lib/discoveryCase.js';
import { makeMonthlyBudget, monthKey } from '../lib/budget.js';

const listing = readFileSync(fileURLToPath(new URL('./fixtures/discovery/match-listing.html', import.meta.url)), 'utf8');
const ENV = { SUPABASE_URL: 'https://proj.supabase.co/', SUPABASE_SERVICE_ROLE_KEY: 'service-key-xyz' };
const CASE = '11670000-0000-4000-8000-0000000000c1';
const USER = '11670000-0000-4000-8000-0000000000a1';
const URL1 = 'https://www.spokeo.com/jane-testperson/IL/Springfield/abc';
const TASK = { case_id: CASE, user_id: USER, state: 'discovering', recipe_id: 'spokeo', listing_url: null, subject_name: 'Jane Testperson', subject_city: 'Springfield' };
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
  fetchPage: async () => ({ status: 200, html: listing }), ...over,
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

test('run: a discovering case with consent and a matching page gives a listed result and a found patch', async () => {
  const r = await runDiscoveryForCase(ports());
  assert.equal(r.ok, true);
  assert.equal(r.result.state, 'listed');
  assert.deepEqual(r.patch, { listing_url: URL1, discovery_method: 'search_api', state: 'found' });
});

test('run: no authorisation for discovery means refused, with no search and no page fetch', async () => {
  let n = 0;
  const p = ports({ authorisations: [], search: async () => { n++; return { ok: true, results: [] }; }, fetchPage: async () => { n++; return { status: 200, html: '' }; } });
  assert.deepEqual(await runDiscoveryForCase(p), { ok: false, refused: 'consent_missing' });
  assert.equal(n, 0);
  assert.deepEqual(await runDiscoveryForCase(ports({ authorisations: [{ case_id: null, scope: 'removal', signed_at: 'x' }], search: async () => { n++; } })), { ok: false, refused: 'consent_missing' });
  assert.equal(n, 0);
});

test('run: refuses a case that is not in discovering, has no name or city, or has an unknown recipe', async () => {
  for (const [over, why] of [
    [{ task: { ...TASK, state: 'found' } }, 'case_not_discovering'],
    [{ task: { ...TASK, state: 'queued' } }, 'case_not_discovering'],
    [{ task: null }, 'case_not_discovering'],
    [{ task: { ...TASK, subject_name: null } }, 'subject_missing'],
    [{ task: { ...TASK, subject_city: '  ' } }, 'subject_missing'],
    [{ task: { ...TASK, recipe_id: 'nope' } }, 'unknown_recipe'],
  ]) {
    let n = 0;
    const r = await runDiscoveryForCase(ports({ ...over, search: async () => { n++; return { ok: true, results: [] }; } }));
    assert.deepEqual(r, { ok: false, refused: why });
    assert.equal(n, 0, why);
  }
});

test('run: a non-matching page gives no patch (nothing is queued), and a 403 gives not_checked with no patch', async () => {
  let r = await runDiscoveryForCase(ports({ fetchPage: async () => ({ status: 200, html: '<h1>Jane Smith</h1><p>Springfield</p>' }) }));
  assert.equal(r.ok, true);
  assert.equal(r.patch, null);
  assert.equal(r.result.state, 'not_listed');
  r = await runDiscoveryForCase(ports({ fetchPage: async () => ({ status: 403, html: '' }) }));
  assert.equal(r.patch, null);
  assert.equal(r.result.state, 'not_checked');
});

test('run: Free-plan budget spent means not_checked quota_exhausted and no search', async () => {
  let n = 0;
  const r = await runDiscoveryForCase(ports({ budget: mem(200), search: async () => { n++; return { ok: true, results: [] }; } }));
  assert.equal(n, 0);
  assert.equal(r.result.state, 'not_checked');
  assert.equal(r.result.not_checked_reason, 'quota_exhausted');
  assert.equal(r.patch, null);
});
