// MPC-11670: the page fetcher, fakes only. The registry entry ships OFF, so the real registry refuses every call.
import test from 'node:test';
import assert from 'node:assert/strict';
import recipientsData from '../../../shared/recipients/recipients.data.js';
import { makeRegisteredPageFetcher, PAGE_UA } from '../lib/pageFetch.js';
import { discoverBroker } from '../lib/discovery.js';
import { PERSON } from './helpers.mjs';

const URL1 = 'https://www.spokeo.com/jane-testperson/IL/Springfield/abc';
const withEnabled = (on) => ({ ...recipientsData, recipients: recipientsData.recipients.map((e) => (e.key === 'broker-listing-page' ? { ...e, enabled: on } : e)) });
const okCtx = (extra = {}) => ({ registry: withEnabled(true), flags: { BROKER_PAGE_FETCH_ENABLED: true }, consentId: 'c1', ...extra });

test('registry: the shipped entry is OFF, user_supplied, third party, carries no personal data item beyond page_load', () => {
  const e = recipientsData.recipients.find((r) => r.key === 'broker-listing-page');
  assert.equal(e.enabled, false);
  assert.equal(e.host_kind, 'user_supplied');
  assert.deepEqual(e.data_items, ['page_load']);
  assert.equal(e.party, 'third');
  assert.equal(e.flag, 'BROKER_PAGE_FETCH_ENABLED');
});

test('with the shipped (OFF) registry the call is refused and nothing is fetched', async () => {
  let sent = 0;
  const fetchPage = makeRegisteredPageFetcher({ ctx: { flags: { BROKER_PAGE_FETCH_ENABLED: true }, consentId: 'c1', fetchImpl: async () => { sent++; return new Response('x'); } } });
  await assert.rejects(() => fetchPage(URL1), /DISABLED/);
  assert.equal(sent, 0);
});

test('refused with the flag off, or with no consent id, even if the entry were enabled', async () => {
  for (const ctx of [{ registry: withEnabled(true), flags: {}, consentId: 'c1' }, { registry: withEnabled(true), flags: { BROKER_PAGE_FETCH_ENABLED: true } }]) {
    let sent = 0;
    const fetchPage = makeRegisteredPageFetcher({ ctx: { ...ctx, fetchImpl: async () => { sent++; return new Response('x'); } } });
    await assert.rejects(() => fetchPage(URL1));
    assert.equal(sent, 0);
  }
});

test('enabled: one plain GET, honest user agent, nothing about the person, body returned', async () => {
  const seen = []; const logs = [];
  const fetchPage = makeRegisteredPageFetcher({ ctx: okCtx({ fetchImpl: async (u, init) => { seen.push({ u: String(u), init }); return new Response('<h1>Jane Testperson</h1>', { status: 200, headers: { 'content-type': 'text/html' } }); }, log: (e) => logs.push(e) }) });
  const r = await fetchPage(URL1);
  assert.deepEqual(r, { status: 200, html: '<h1>Jane Testperson</h1>' });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].init.method, 'GET');
  assert.equal(seen[0].init.headers['User-Agent'], PAGE_UA);
  assert.equal(seen[0].init.redirect, 'manual');
  assert.equal(JSON.stringify(seen[0].init).includes('Testperson'), false);
  assert.deepEqual(logs[0].items, [], 'declared sent is empty');
});

test('a redirect to ANOTHER host is refused by the wrapper (RecipientError), and discovery reports not_checked, never not_listed', async () => {
  const fetchPage = makeRegisteredPageFetcher({ ctx: okCtx({ fetchImpl: async () => new Response(null, { status: 302, headers: { location: 'https://evil.example.test/x' } }) }) });
  await assert.rejects(() => fetchPage(URL1), /REDIRECT_BLOCKED/);
  const r = await discoverBroker({ broker: { id: 'spokeo', domain: 'spokeo.com' }, person: PERSON, search: async () => ({ ok: true, results: [{ url: URL1 }] }), fetchPage });
  assert.equal(r.state, 'not_checked');
  assert.equal(r.not_checked_reason, 'candidate_unreachable');
});

test('a redirect within the same site is followed by the wrapper; a redirect loop is refused (not_checked)', async () => {
  let n = 0;
  const follow = makeRegisteredPageFetcher({ ctx: okCtx({ fetchImpl: async () => (++n === 1
    ? new Response(null, { status: 302, headers: { location: 'https://www.spokeo.com/elsewhere' } })
    : new Response('<h1>Jane Testperson</h1>', { status: 200 })) }) });
  assert.deepEqual(await follow(URL1), { status: 200, html: '<h1>Jane Testperson</h1>' });
  assert.equal(n, 2);
  const loop = makeRegisteredPageFetcher({ ctx: okCtx({ fetchImpl: async () => new Response(null, { status: 302, headers: { location: 'https://www.spokeo.com/again' } }) }) });
  await assert.rejects(() => loop(URL1), /REDIRECT_BLOCKED/);
  const r = await discoverBroker({ broker: { id: 'spokeo', domain: 'spokeo.com' }, person: PERSON, search: async () => ({ ok: true, results: [{ url: URL1 }] }), fetchPage: loop });
  assert.equal(r.state, 'not_checked');
});

test('end to end with discovery: 403 is not_checked, a matching page is listed', async () => {
  const mk = (status, body) => makeRegisteredPageFetcher({ ctx: okCtx({ fetchImpl: async () => new Response(body, { status }) }) });
  const base = { broker: { id: 'spokeo', domain: 'spokeo.com' }, person: PERSON, search: async () => ({ ok: true, results: [{ url: URL1 }] }) };
  assert.equal((await discoverBroker({ ...base, fetchPage: mk(403, 'Access denied') })).state, 'not_checked');
  const ok = await discoverBroker({ ...base, fetchPage: mk(200, '<h1>Jane Testperson</h1><p>Springfield, IL</p>') });
  assert.equal(ok.state, 'listed');
  assert.deepEqual(ok.listings, [{ url: URL1, method: 'search_api' }]);
});
