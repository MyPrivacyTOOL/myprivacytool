// MPC-11671: the page fetcher: composes an injected browser and an injected search into what verify() reads. node --test, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeFetchPage, FetchError } from '../lib/fetcher.js';
import { runVerify } from '../lib/recipe.js';
import { RECIPES } from '../recipes/index.js';
import { json } from './helpers.mjs';

const CASE = { case_id: 'c1', recipe_id: 'spokeo', listing_url: 'https://www.spokeo.com/jane-testperson/123', subject: { full_name: 'Jane Testperson', city: 'Springfield', email_hash: 'a'.repeat(64) } };
const GONE = { status: 404, html: '', screenshot: new Uint8Array([137, 80, 78, 71]) };

function ports({ shot = GONE, found = json('spokeo-search-empty.json') } = {}) {
  const calls = { browser: [], search: [] };
  return {
    calls,
    browser: { fetchListing: async (u) => { calls.browser.push(u); if (shot instanceof Error) throw shot; return shot; } },
    search: async (q) => { calls.search.push(q); if (found instanceof Error) throw found; return found; },
  };
}
const code = async (p) => { try { await p; return null; } catch (e) { return e instanceof FetchError ? e.code : `other:${e?.name}`; } };

test('one fetch of the listing, one search with the registered query shape, and the artifacts runDueRechecks stores', async () => {
  const p = ports();
  const out = await makeFetchPage(p)(CASE);
  assert.deepEqual(p.calls.browser, [CASE.listing_url]);
  assert.deepEqual(p.calls.search, ['site:spokeo.com "Jane Testperson" "Springfield"']);
  assert.equal(out.page.status, 404);
  assert.equal(out.page.url, CASE.listing_url);
  assert.deepEqual(out.person, { full_name: 'Jane Testperson', city: 'Springfield', listing_url: CASE.listing_url });
  assert.deepEqual(out.artifacts.map((a) => [a.phase, a.artifact, a.httpStatus]), [['after', 'screenshot', 404], ['after', 'html', 404]]);
  assert.equal(out.artifacts[0].bytes, GONE.screenshot);
});

test('what it returns is exactly what verify() reads: page gone AND search empty -> removed, both signals', async () => {
  const out = await makeFetchPage(ports())(CASE);
  const r = await runVerify(RECIPES.spokeo, out.page, out.person);
  assert.equal(r.verdict, 'removed');
  assert.deepEqual([...r.signals].sort(), ['page_content', 'search_result']);
});

test('a search that is refused, over budget, broken or returns junk is an unknown signal, never gone: verdict unknown', async () => {
  for (const found of [{ ok: false, results: [] }, new Error('FLAG_OFF'), null, 'junk', { ok: true }, { ok: 'yes', results: [] }]) {
    const out = await makeFetchPage(ports({ found }))(CASE);
    assert.deepEqual(out.page.search, { ok: false, results: [] }, String(found));
    assert.equal((await runVerify(RECIPES.spokeo, out.page, out.person)).verdict, 'unknown', String(found));
  }
});

test('the broker page is fetched only on the recipe domain over https; anything else is refused before any request', async () => {
  for (const url of ['https://evil.test/spokeo.com', 'https://spokeo.com.evil.test/x', 'https://notspokeo.com/x', 'http://www.spokeo.com/x', 'ftp://www.spokeo.com/x', 'not a url', '', null, undefined]) {
    const p = ports();
    assert.equal(await code(makeFetchPage(p)({ ...CASE, listing_url: url })), 'off_domain', String(url));
    assert.equal(p.calls.browser.length + p.calls.search.length, 0, String(url));
  }
  const p = ports();
  await makeFetchPage(p)({ ...CASE, listing_url: 'https://spokeo.com/x' });
  assert.equal(p.calls.browser.length, 1);
});

test('a case without its identifiers, or with an unregistered recipe, is a coded failure and nothing is sent anywhere', async () => {
  for (const [c, want] of [
    [{ ...CASE, subject: null }, 'no_subject'],
    [{ ...CASE, subject: { full_name: 'Jane', city: null, email_hash: 'a'.repeat(64) } }, 'no_subject'],
    [{ ...CASE, recipe_id: 'nope' }, 'recipe_not_registered'],
    [undefined, 'recipe_not_registered'],
  ]) {
    const p = ports();
    assert.equal(await code(makeFetchPage(p)(c)), want);
    assert.equal(p.calls.browser.length + p.calls.search.length, 0);
  }
});

test('a browser failure is a code, and the error text (which can hold a URL or a name) is dropped', async () => {
  for (const shot of [new Error('net::ERR https://www.spokeo.com/jane-testperson'), null, {}, { status: '200' }]) {
    const p = ports({ shot });
    const e = await makeFetchPage(p)(CASE).catch((x) => x);
    assert.ok(e instanceof FetchError && e.code === 'browser_failed' && !e.message.includes('jane'), String(shot));
    assert.equal(p.calls.search.length, 0, 'no search after a failed fetch');
  }
});

test('no safe query (a blank city) means the page is fetched but no search is sent, and a missing screenshot is stored as a capture failure, not dropped', async () => {
  const p = ports({ shot: { status: 200, html: '<html>x</html>' } });
  const out = await makeFetchPage(p)({ ...CASE, subject: { full_name: 'Jane Testperson', city: '   ', email_hash: 'a'.repeat(64) } });
  assert.equal(p.calls.browser.length, 1);
  assert.equal(p.calls.search.length, 0, 'nothing is sent to the search provider without a safe query');
  assert.deepEqual(out.page.search, { ok: false, results: [] });
  assert.equal(out.artifacts[0].bytes, null);
  assert.equal(out.artifacts[1].bytes, '<html>x</html>');
});

test('construction needs both ports', () => {
  assert.throws(() => makeFetchPage({ search: async () => ({}) }), TypeError);
  assert.throws(() => makeFetchPage({ browser: { fetchListing: async () => ({}) } }), TypeError);
});
