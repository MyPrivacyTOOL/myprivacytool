// MPC-11670: discovery tests. Fixtures only (test/fixtures/discovery/, SYNTHETIC hand-written pages), no live network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  buildQuery, nameTokens, verifyIdentity, selectCandidates, checkCandidate, discoverBroker, discoverCase, listingToCasePatch,
  DISCOVERY_METHODS, MAX_CANDIDATES_PER_BROKER,
} from '../lib/discovery.js';
import { PERSON } from './helpers.mjs';

const dir = fileURLToPath(new URL('./fixtures/discovery/', import.meta.url));
const page = (name) => readFileSync(`${dir}${name}`, 'utf8');
const BROKER = { id: 'spokeo', domain: 'spokeo.com' };
const U = (p) => `https://www.spokeo.com/${p}`;

/** A fake search API that returns the given URLs, and a fake page fetch backed by a url -> {status, html} map. Records every call. */
function ports(pages, urls = Object.keys(pages)) {
  const calls = { search: [], fetch: [] };
  return {
    calls,
    search: async (q) => { calls.search.push(q); return { ok: true, results: urls.map((url) => ({ url, title: 't', snippet: 's' })) }; },
    fetchPage: async (url) => { calls.fetch.push(url); return pages[url] ?? { status: 404, html: '' }; },
  };
}

test('query: site:<domain> "<full name>" "<city>", one per broker', () => {
  assert.equal(buildQuery('spokeo.com', PERSON), 'site:spokeo.com "Jane Testperson" "Springfield"');
  assert.equal(buildQuery('spokeo.com', { full_name: 'Jane "JT" Testperson', city: 'Spring"field' }), 'site:spokeo.com "Jane JT Testperson" "Spring field"');
  assert.equal(buildQuery('spokeo.com', { full_name: 'Jane Testperson' }), null, 'no city: no query');
  assert.equal(buildQuery('spokeo.com', { full_name: 'Al Bo', city: 'Springfield' }), null, 'no name token of 3+ characters: no query');
  assert.equal(buildQuery('not a domain', PERSON), null);
});

test('name tokens: 3+ characters, accents and punctuation removed', () => {
  assert.deepEqual(nameTokens("Jane O'Brien-Lee"), ['jane', 'brien', 'lee']);
  assert.deepEqual(nameTokens('José Álvarez'), ['jose', 'alvarez']);
  assert.deepEqual(nameTokens('Li Wu Chan'), ['chan']);
});

test('a matching name + city is a listing', async () => {
  const url = U('jane-testperson/IL/Springfield/abc');
  const p = ports({ [url]: { status: 200, html: page('match-listing.html') } });
  const r = await discoverBroker({ broker: BROKER, person: PERSON, ...p });
  assert.equal(r.state, 'listed');
  assert.deepEqual(r.listings, [{ url, method: 'search_api' }]);
  assert.deepEqual(p.calls.search, ['site:spokeo.com "Jane Testperson" "Springfield"']);
});

test('a partial name is not a listing, and it is discarded, not queued', async () => {
  for (const f of ['partial-name.html', 'first-name-only.html', 'substring-trap.html']) {
    assert.equal(verifyIdentity(page(f), PERSON).ok, false, f);
  }
  const url = U('jane-smith');
  const r = await discoverBroker({ broker: BROKER, person: PERSON, ...ports({ [url]: { status: 200, html: page('partial-name.html') } }) });
  assert.equal(r.state, 'not_listed');
  assert.deepEqual(r.listings, []);
  assert.deepEqual(r.discarded, [{ url, reason: 'name_not_confirmed' }]);
});

test('a name on a different city page is not a listing', async () => {
  const url = U('jane-testperson/OR/Portland/xyz');
  const r = await discoverBroker({ broker: BROKER, person: PERSON, ...ports({ [url]: { status: 200, html: page('other-city.html') } }) });
  assert.equal(r.state, 'not_listed');
  assert.deepEqual(r.discarded, [{ url, reason: 'city_not_confirmed' }]);
});

test('a 403, a 429, a 5xx, a CAPTCHA or a block page is not_checked, never not_listed', async () => {
  const cases = {
    403: { status: 403, html: page('blocked.html') },
    429: { status: 429, html: '' },
    503: { status: 503, html: '' },
    captcha: { status: 200, html: page('challenge.html') },
    blockpage: { status: 200, html: page('blocked.html') },
  };
  for (const [name, res] of Object.entries(cases)) {
    const url = U(`candidate-${name}`);
    const r = await discoverBroker({ broker: BROKER, person: PERSON, ...ports({ [url]: res }) });
    assert.equal(r.state, 'not_checked', name);
    assert.ok(['candidate_blocked', 'candidate_unreachable'].includes(r.not_checked_reason), name);
    assert.deepEqual(r.listings, [], name);
  }
});

test('a thrown fetch is not_checked, and a failed search is not_checked (search_failed), never not_listed', async () => {
  const url = U('x');
  let r = await discoverBroker({ broker: BROKER, person: PERSON, search: async () => ({ ok: true, results: [{ url }] }), fetchPage: async () => { throw new Error('boom'); } });
  assert.equal(r.state, 'not_checked');
  assert.equal(r.not_checked_reason, 'candidate_unreachable');
  for (const bad of [async () => ({ ok: false, results: [] }), async () => { throw new Error('429'); }, async () => null, async () => ({ ok: true })]) {
    r = await discoverBroker({ broker: BROKER, person: PERSON, search: bad, fetchPage: async () => ({ status: 200, html: '' }) });
    assert.equal(r.state, 'not_checked');
    assert.equal(r.not_checked_reason, 'search_failed');
  }
});

test('a blocked candidate does not hide a verified one, and does not turn a rejected one into "listed"', async () => {
  const good = U('good'); const blocked = U('blocked');
  let r = await discoverBroker({ broker: BROKER, person: PERSON, ...ports({ [blocked]: { status: 403, html: '' }, [good]: { status: 200, html: page('match-listing.html') } }) });
  assert.equal(r.state, 'listed');
  assert.deepEqual(r.listings.map((l) => l.url), [good]);
  r = await discoverBroker({ broker: BROKER, person: PERSON, ...ports({ [blocked]: { status: 403, html: '' }, [U('smith')]: { status: 200, html: page('partial-name.html') } }) });
  assert.equal(r.state, 'not_checked', 'one rejected + one blocked is not "not listed"');
});

test('no candidates at all is not_listed (search ran), a stale 404 is discarded', async () => {
  let r = await discoverBroker({ broker: BROKER, person: PERSON, ...ports({}, []) });
  assert.equal(r.state, 'not_listed');
  const url = U('stale');
  r = await discoverBroker({ broker: BROKER, person: PERSON, ...ports({ [url]: { status: 404, html: '' } }) });
  assert.equal(r.state, 'not_listed');
  assert.deepEqual(r.discarded, [{ url, reason: 'not_found' }]);
});

test('no name token or no city: not_checked (input_missing), and nothing is searched or fetched', async () => {
  const p = ports({});
  const r = await discoverBroker({ broker: BROKER, person: { full_name: 'Al Bo', city: 'Springfield' }, ...p });
  assert.equal(r.state, 'not_checked');
  assert.equal(r.not_checked_reason, 'input_missing');
  assert.deepEqual(p.calls, { search: [], fetch: [] });
});

test('only https pages on the broker domain are fetched; duplicates and the cap are applied', async () => {
  const good = U('a');
  const urls = [good, `${good}#frag`, 'http://www.spokeo.com/insecure', 'https://evil.example.com/jane-testperson', 'https://spokeo.com.evil.example/x', 'not a url'];
  const { keep, discarded } = selectCandidates(urls.map((url) => ({ url })), 'spokeo.com');
  assert.deepEqual(keep, [good]);
  assert.deepEqual(discarded.map((d) => d.reason).sort(), ['duplicate', 'not_https', 'off_domain', 'off_domain']);
  const many = Array.from({ length: 9 }, (_, i) => ({ url: U(`p${i}`) }));
  const capped = selectCandidates(many, 'spokeo.com');
  assert.equal(capped.keep.length, MAX_CANDIDATES_PER_BROKER);
  assert.equal(capped.discarded.length, 9 - MAX_CANDIDATES_PER_BROKER);
  const p = ports({}, urls);
  await discoverBroker({ broker: BROKER, person: PERSON, ...p });
  assert.deepEqual(p.calls.fetch, [good], 'nothing off-domain or insecure is ever fetched');
});

test('a snippet alone is never evidence: the page is fetched and read', async () => {
  const url = U('snippet-only');
  const search = async () => ({ ok: true, results: [{ url, title: 'Jane Testperson, Springfield, IL', snippet: 'Jane Testperson in Springfield' }] });
  const r = await discoverBroker({ broker: BROKER, person: PERSON, search, fetchPage: async () => ({ status: 200, html: page('partial-name.html') }) });
  assert.equal(r.state, 'not_listed');
});

test('method is recorded per listing; only a verified listing becomes a case patch', async () => {
  const url = U('ok');
  const r = await discoverBroker({ broker: BROKER, person: PERSON, ...ports({ [url]: { status: 200, html: page('match-listing.html') } }) });
  assert.ok(DISCOVERY_METHODS.includes(r.listings[0].method));
  assert.deepEqual(listingToCasePatch(r, r.listings[0]), { listing_url: url, discovery_method: 'search_api', state: 'found' });
  assert.equal(listingToCasePatch(r, { url: U('not-in-result'), method: 'search_api' }), null, 'a URL that was not verified can not be queued');
  assert.equal(listingToCasePatch(r, { url, method: 'guess' }), null, 'unknown method is refused');
  const none = await discoverBroker({ broker: BROKER, person: PERSON, ...ports({ [U('s')]: { status: 200, html: page('partial-name.html') } }) });
  assert.equal(listingToCasePatch(none, { url: U('s'), method: 'search_api' }), null, 'a discarded candidate can not be queued');
});

test('discoverCase: one query per broker, in order', async () => {
  const p = ports({});
  const out = await discoverCase({ brokers: [BROKER, { id: 'whitepages', domain: 'whitepages.com' }], person: PERSON, ...p });
  assert.deepEqual(out.map((r) => r.broker_id), ['spokeo', 'whitepages']);
  assert.deepEqual(p.calls.search, ['site:spokeo.com "Jane Testperson" "Springfield"', 'site:whitepages.com "Jane Testperson" "Springfield"']);
});

test('checkCandidate never throws', async () => {
  for (const f of [undefined, null, async () => undefined, async () => ({ status: 200 }), async () => { throw new Error('x'); }]) {
    const c = await checkCandidate(U('x'), PERSON, f ?? (async () => { throw new TypeError('no fetch'); }));
    assert.ok(['verified', 'rejected', 'not_checked'].includes(c.verdict));
  }
});

// Labelled fixture set: which pages ARE the person (truth) vs what the verifier says. This is the false-positive rate the PR reports.
// SYNTHETIC pages: it measures the rule against the traps we thought of, not against real broker pages.
const LABELLED = [
  { file: 'match-listing.html', is_person: true },
  { file: 'partial-name.html', is_person: false },
  { file: 'first-name-only.html', is_person: false },
  { file: 'other-city.html', is_person: false },
  { file: 'substring-trap.html', is_person: false },
  // KNOWN LIMITATION: the person is only a "possible relative" on someone else's page in the same city. The rule in the task (every name
  // token + the city) accepts it. It is labelled is_person:false so the false positive is counted, not hidden. A stricter "name is the
  // page's own title/heading" rule would reject it but is not applied: it needs real broker pages to check it does not lose true listings.
  { file: 'relative-of-other.html', is_person: false },
];

test('false-positive rate on the labelled fixtures (reported, with the known relative-page limitation)', () => {
  let tp = 0; let fp = 0; let fn = 0; let tn = 0;
  const wrong = [];
  for (const c of LABELLED) {
    const said = verifyIdentity(page(c.file), PERSON).ok;
    if (said && c.is_person) tp++; else if (said && !c.is_person) { fp++; wrong.push(c.file); } else if (!said && c.is_person) fn++; else tn++;
  }
  const verified = tp + fp;
  const rate = verified === 0 ? 0 : fp / verified;
  console.log(`MPC-11670 fixtures: ${LABELLED.length} pages, verified ${verified}, false positives ${fp} (${wrong.join(', ') || 'none'}), false negatives ${fn}; FP rate among verified = ${fp}/${verified} = ${(rate * 100).toFixed(0)}%; FP rate among the ${tn + fp} wrong pages = ${fp}/${tn + fp}`);
  assert.equal(fn, 0, 'the true listing must verify');
  assert.deepEqual(wrong, ['relative-of-other.html'], 'exactly the documented limitation, nothing new');
});
