// MPC-11670: wiring guards. Fixtures and fakes only: no network, no key. SerpAPI Free plan only (250/month, stop at 200).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import recipientsData from '../../../shared/recipients/recipients.data.js';
import { makeMonthlyBudget, monthKey, SERPAPI_FREE_MONTHLY_SEARCHES, SERPAPI_STOP_AT } from '../lib/budget.js';
import { hasDiscoveryConsent } from '../lib/consent.js';
import { runDiscovery } from '../lib/discoveryRun.js';
import { makeRegisteredSerpapiSearch } from '../lib/serpapiRecipient.js';
import { parseSerpapi } from '../lib/searchSerpapi.js';
import { PERSON } from './helpers.mjs';

const listing = readFileSync(fileURLToPath(new URL('./fixtures/discovery/match-listing.html', import.meta.url)), 'utf8');
const CASE = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const AUTH = [{ case_id: CASE, scope: 'discovery, removal', signed_at: '2026-11-30T00:00:00Z' }];
const BROKERS = [{ id: 'spokeo', domain: 'spokeo.com' }, { id: 'whitepages', domain: 'whitepages.com' }];
const URL1 = 'https://www.spokeo.com/jane-testperson/IL/Springfield/abc';

const memBudget = (start = 0, stopAt) => {
  const store = { [monthKey(new Date())]: start };
  return { store, budget: makeMonthlyBudget({ load: async (m) => store[m] ?? 0, save: async (m, n) => { store[m] = n; }, stopAt }) };
};

test('the free plan is the only plan: stop-at can never exceed 250, default 200', () => {
  assert.equal(SERPAPI_FREE_MONTHLY_SEARCHES, 250);
  assert.equal(SERPAPI_STOP_AT, 200);
  assert.throws(() => makeMonthlyBudget({ load: async () => 0, save: async () => {}, stopAt: 251 }), RangeError);
  assert.throws(() => makeMonthlyBudget({ load: async () => 0, save: async () => {}, stopAt: -1 }), RangeError);
});

test('budget: reserves up to the stop-at, then false; counts per UTC month', async () => {
  const { store, budget } = memBudget(198);
  assert.equal(await budget.reserve(), true);
  assert.equal(await budget.reserve(), true);
  assert.equal(await budget.reserve(), false);
  assert.equal(store[monthKey(new Date())], 200);
  assert.equal(await budget.remaining(), 0);
  const next = makeMonthlyBudget({ load: async () => 0, save: async () => {}, now: () => new Date('2027-01-01T00:00:00Z') });
  assert.equal(monthKey(new Date('2027-01-01T00:00:00Z')), '2027-01');
  assert.equal(await next.reserve(), true);
});

test('budget: an unreadable or unwritable counter means do not search', async () => {
  assert.equal(await makeMonthlyBudget({ load: async () => { throw new Error('db'); }, save: async () => {} }).reserve(), false);
  assert.equal(await makeMonthlyBudget({ load: async () => 0, save: async () => { throw new Error('db'); } }).reserve(), false);
  assert.equal(await makeMonthlyBudget({ load: async () => 'x', save: async () => {} }).reserve(), false);
});

test('consent: only a signed authorisation for this case (or for every case) that names discovery', () => {
  assert.equal(hasDiscoveryConsent(AUTH, CASE), true);
  assert.equal(hasDiscoveryConsent([{ case_id: null, scope: 'Discovery', signed_at: 'x' }], CASE), true);
  assert.equal(hasDiscoveryConsent(AUTH, OTHER), false, 'another case');
  assert.equal(hasDiscoveryConsent([{ case_id: CASE, scope: 'removal', signed_at: 'x' }], CASE), false, 'scope without discovery');
  assert.equal(hasDiscoveryConsent([{ case_id: CASE, scope: 'rediscovery', signed_at: 'x' }], CASE), false, 'word must match whole');
  assert.equal(hasDiscoveryConsent([{ case_id: CASE, scope: 'discovery', signed_at: null }], CASE), false, 'unsigned');
  for (const bad of [undefined, null, [], 'x', [null], [{}]]) assert.equal(hasDiscoveryConsent(bad, CASE), false);
  assert.equal(hasDiscoveryConsent(AUTH, undefined), false);
});

test('no consent: refused, and NO search and NO page fetch is made', async () => {
  let searched = 0; let fetched = 0;
  const { budget, store } = memBudget();
  const r = await runDiscovery({ caseId: CASE, person: PERSON, authorisations: [], brokers: BROKERS, budget,
    search: async () => { searched++; return { ok: true, results: [] }; }, fetchPage: async () => { fetched++; return { status: 200, html: '' }; } });
  assert.deepEqual(r, { ok: false, refused: 'consent_missing' });
  assert.deepEqual([searched, fetched], [0, 0]);
  assert.equal(store[monthKey(new Date())], 0, 'no budget used either');
});

test('with consent: one search per broker, verified listing becomes a patch, method search_api', async () => {
  const queries = [];
  const { budget, store } = memBudget();
  const r = await runDiscovery({ caseId: CASE, person: PERSON, authorisations: AUTH, brokers: BROKERS, budget,
    search: async (q) => { queries.push(q); return { ok: true, results: q.includes('spokeo') ? [{ url: URL1 }] : [] }; },
    fetchPage: async () => ({ status: 200, html: listing }) });
  assert.equal(r.ok, true);
  assert.equal(queries.length, 2);
  assert.deepEqual(r.results.map((x) => x.state), ['listed', 'not_listed']);
  assert.deepEqual(r.patches, [{ listing_url: URL1, discovery_method: 'search_api', state: 'found' }]);
  assert.equal(store[monthKey(new Date())], 2);
});

test('budget spent: not_checked quota_exhausted, search never called, and the rest of the brokers are not searched either', async () => {
  let searched = 0;
  const { budget } = memBudget(200);
  const r = await runDiscovery({ caseId: CASE, person: PERSON, authorisations: AUTH, brokers: BROKERS, budget,
    search: async () => { searched++; return { ok: true, results: [] }; }, fetchPage: async () => ({ status: 200, html: '' }) });
  assert.equal(searched, 0);
  assert.deepEqual(r.results.map((x) => [x.state, x.not_checked_reason]), [['not_checked', 'quota_exhausted'], ['not_checked', 'quota_exhausted']]);
  assert.deepEqual(r.patches, []);
});

test('SerpAPI out-of-quota body is quota_exhausted; other errors stay search_failed', () => {
  assert.deepEqual(parseSerpapi({ error: 'Your account has run out of searches.' }), { ok: false, reason: 'quota_exhausted', results: [] });
  assert.deepEqual(parseSerpapi({ error: 'Invalid API key.' }), { ok: false, results: [] });
});

// ---- the registered recipient: refuses until Chris switches it on ----
const OK_BODY = { search_metadata: { status: 'Success' }, organic_results: [{ title: 't', link: URL1, snippet: 's' }] };
const entry = (r) => r.recipients.find((e) => e.key === 'serpapi-discovery');
const withEnabled = (on) => ({ ...recipientsData, recipients: recipientsData.recipients.map((e) => (e.key === 'serpapi-discovery' ? { ...e, enabled: on } : e)) });

test('registry: the shipped entry is switched OFF, names only name and city, third party, 31 days, flag-gated', () => {
  const e = entry(recipientsData);
  assert.equal(e.enabled, false);
  assert.deepEqual(e.data_items, ['name', 'city']);
  assert.deepEqual(e.hosts, ['serpapi.com']);
  assert.equal(e.party, 'third');
  assert.equal(e.retention.days, 31);
  assert.equal(e.flag, 'SERPAPI_DISCOVERY_ENABLED');
  assert.equal(e.phase, 'post_click');
});

test('wrapper refuses with the shipped (OFF) registry: nothing is sent', async () => {
  let sent = 0;
  const search = makeRegisteredSerpapiSearch({ apiKey: 'K', ctx: { flags: { SERPAPI_DISCOVERY_ENABLED: true }, consentId: 'c1', fetchImpl: async () => { sent++; return Response.json(OK_BODY); } } });
  assert.deepEqual(await search('site:spokeo.com "Jane Testperson" "Springfield"'), { ok: false, results: [] });
  assert.equal(sent, 0);
});

test('wrapper refuses when the flag is off or there is no consent id, even if the entry were enabled', async () => {
  for (const ctx of [{ flags: {}, consentId: 'c1' }, { flags: { SERPAPI_DISCOVERY_ENABLED: true } }]) {
    let sent = 0;
    const search = makeRegisteredSerpapiSearch({ apiKey: 'K', ctx: { ...ctx, registry: withEnabled(true), fetchImpl: async () => { sent++; return Response.json(OK_BODY); } } });
    assert.equal((await search('q')).ok, false);
    assert.equal(sent, 0);
  }
});

test('wrapper, entry enabled + flag on + consent id: one GET to serpapi.com, log has item NAMES only, key not logged', async () => {
  const logs = []; const urls = [];
  const search = makeRegisteredSerpapiSearch({ apiKey: 'SECRETKEY', ctx: {
    registry: withEnabled(true), flags: { SERPAPI_DISCOVERY_ENABLED: true }, consentId: 'c1',
    fetchImpl: async (u) => { urls.push(String(u)); return Response.json(OK_BODY); }, log: (e) => logs.push(e) } });
  const r = await search('site:spokeo.com "Jane Testperson" "Springfield"');
  assert.equal(r.ok, true);
  assert.equal(r.results[0].url, URL1);
  assert.equal(urls.length, 1);
  assert.equal(new URL(urls[0]).hostname, 'serpapi.com');
  assert.equal(logs.length, 1);
  assert.deepEqual(logs[0].items, ['name', 'city']);
  assert.equal(JSON.stringify(logs).includes('SECRETKEY'), false);
  assert.equal(JSON.stringify(logs).includes('Testperson'), false);
});
