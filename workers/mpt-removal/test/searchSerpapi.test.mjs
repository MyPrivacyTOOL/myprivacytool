// MPC-11670: SerpAPI adapter, fixtures only, no network, no key.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSerpapiUrl, parseSerpapi, makeSerpapiSearch } from '../lib/searchSerpapi.js';
import { discoverBroker } from '../lib/discovery.js';
import { PERSON } from './helpers.mjs';

const EP = 'https://serpapi.example.test/search.json'; // a placeholder host: the real endpoint is passed in at wiring time
const OK = { search_metadata: { status: 'Success' }, organic_results: [
  { position: 1, title: 'Jane Testperson, Springfield, IL | Spokeo', link: 'https://www.spokeo.com/jane-testperson/IL/Springfield/abc', snippet: 'Jane Testperson in Springfield, IL.' },
  { position: 2, title: 'no link' },
] };

test('url: engine, q, api_key and nothing else; the query is encoded', () => {
  const u = new URL(buildSerpapiUrl(EP, 'site:spokeo.com "Jane Testperson" "Springfield"', 'KEY'));
  assert.equal(u.origin + u.pathname, EP);
  assert.equal(u.searchParams.get('engine'), 'google');
  assert.equal(u.searchParams.get('q'), 'site:spokeo.com "Jane Testperson" "Springfield"');
  assert.equal(u.searchParams.get('api_key'), 'KEY');
  assert.deepEqual([...u.searchParams.keys()].sort(), ['api_key', 'engine', 'q'], 'no undocumented parameters');
});

test('parse: organic results become { url, title, snippet }; an entry with no link is dropped', () => {
  assert.deepEqual(parseSerpapi(OK), { ok: true, results: [{ url: 'https://www.spokeo.com/jane-testperson/IL/Springfield/abc', title: 'Jane Testperson, Springfield, IL | Spokeo', snippet: 'Jane Testperson in Springfield, IL.' }] });
});

test('parse: success with no organic_results is ok:true and empty; an error or a non-Success status is ok:false', () => {
  assert.deepEqual(parseSerpapi({ search_metadata: { status: 'Success' } }), { ok: true, results: [] });
  for (const bad of [{ error: 'Invalid API key.' }, { search_metadata: { status: 'Error' } }, { search_metadata: { status: 'Processing' } }, null, 'x', {}]) {
    assert.equal(parseSerpapi(bad).ok, false);
  }
});

test('search port: no endpoint, no key, no http port, a thrown call or an error body is ok:false, and the key never leaks', async () => {
  assert.equal((await makeSerpapiSearch({ endpoint: EP, httpGetJson: async () => OK })('q')).ok, false);
  assert.equal((await makeSerpapiSearch({ apiKey: 'K', httpGetJson: async () => OK })('q')).ok, false, 'no endpoint');
  assert.equal((await makeSerpapiSearch({ endpoint: EP, apiKey: 'SECRET' })('q')).ok, false);
  const thrown = await makeSerpapiSearch({ endpoint: EP, apiKey: 'SECRET', httpGetJson: async (u) => { throw new Error(u); } })('q');
  assert.equal(JSON.stringify(thrown).includes('SECRET'), false);
  assert.equal(thrown.ok, false);
  assert.equal((await makeSerpapiSearch({ endpoint: EP, apiKey: 'SECRET', httpGetJson: async () => ({ error: 'x' }) })('q')).ok, false);
});

test('end to end with discovery: the adapter feeds discoverBroker; a failed search is not_checked', async () => {
  const url = 'https://www.spokeo.com/jane-testperson/IL/Springfield/abc';
  const page = { status: 200, html: '<h1>Jane Testperson</h1><p>Springfield, IL</p>' };
  const good = makeSerpapiSearch({ endpoint: EP, apiKey: 'K', httpGetJson: async () => OK });
  let r = await discoverBroker({ broker: { id: 'spokeo', domain: 'spokeo.com' }, person: PERSON, search: good, fetchPage: async () => page });
  assert.equal(r.state, 'listed');
  assert.equal(r.listings[0].url, url);
  const bad = makeSerpapiSearch({ endpoint: EP, apiKey: 'K', httpGetJson: async () => ({ error: 'Invalid API key.' }) });
  r = await discoverBroker({ broker: { id: 'spokeo', domain: 'spokeo.com' }, person: PERSON, search: bad, fetchPage: async () => page });
  assert.equal(r.state, 'not_checked');
  assert.equal(r.not_checked_reason, 'search_failed');
  const spent = makeSerpapiSearch({ endpoint: EP, apiKey: 'K', httpGetJson: async () => ({ error: 'Your account has run out of searches.' }) });
  r = await discoverBroker({ broker: { id: 'spokeo', domain: 'spokeo.com' }, person: PERSON, search: spent, fetchPage: async () => page });
  assert.equal(r.state, 'not_checked');
  assert.equal(r.not_checked_reason, 'quota_exhausted', 'out of free searches: reported, never "not listed", never an upgrade');
});
