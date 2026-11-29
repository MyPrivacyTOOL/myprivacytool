// MPC-11665: dry-run test for the removal spike. No internet, no Spokeo. The browser part skips itself where Chromium is not installed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { classifyListing, detectBlock, mentionsEmailConfirmation } from './verdict.mjs';
import { assertSafeInputs, runDryRun, MIN_DELAY_MS, DEFAULT_EMAIL } from './run.mjs';
import { FIXTURE_NAME, FIXTURE_CITY } from './fixture-server.mjs';

const ids = [FIXTURE_NAME, FIXTURE_CITY];
const page = (body) => `<html><body>${body}</body></html>`;

test('classifyListing: listed, removed, unknown', () => {
  assert.equal(classifyListing({ status: 200, html: page(`<h1>${FIXTURE_NAME}</h1><p>${FIXTURE_CITY}</p>`), identifiers: ids }).verdict, 'listed');
  assert.equal(classifyListing({ status: 404, html: page('nope'), identifiers: ids }).verdict, 'removed');
  assert.equal(classifyListing({ status: 200, html: page('This profile is no longer available.'), identifiers: ids }).verdict, 'removed');
  assert.equal(classifyListing({ status: 200, html: page('Welcome'), identifiers: ids }).verdict, 'unknown', 'absent but no gone text is not removed');
  assert.equal(classifyListing({ status: 200, html: page(FIXTURE_NAME), identifiers: ids }).verdict, 'unknown', 'name without city is not a full match');
  assert.equal(classifyListing({ status: 200, html: page(FIXTURE_NAME), identifiers: [] }).verdict, 'unknown');
  assert.equal(classifyListing({ status: 500, html: '', identifiers: ids }).verdict, 'unknown');
});

test('classifyListing: identifiers in a script tag do not count as listed', () => {
  assert.notEqual(classifyListing({ status: 200, html: page(`<script>var n="${FIXTURE_NAME} ${FIXTURE_CITY}"</script>hello`), identifiers: ids }).verdict, 'listed');
});

test('blocked: CAPTCHA, login wall, ID upload and HTTP walls are blocked, even when the identifiers are on the page', () => {
  const withIds = `${FIXTURE_NAME} ${FIXTURE_CITY}`;
  for (const html of [
    `<div class="g-recaptcha"></div>${withIds}`,
    `<iframe src="https://challenges.cloudflare.com/x"></iframe>`,
    `<label>I'm not a robot</label>`,
    `<input type="password">`,
    `<input type="file" name="id">`,
  ]) assert.equal(classifyListing({ status: 200, html, identifiers: ids }).verdict, 'blocked', html);
  for (const status of [401, 403, 429, 503]) assert.equal(classifyListing({ status, html: '', identifiers: ids }).verdict, 'blocked');
  assert.deepEqual(detectBlock({ status: 200, html: page('fine') }), { blocked: false, kinds: [] });
});

test('mentionsEmailConfirmation reads page text only', () => {
  assert.equal(mentionsEmailConfirmation(page('Check your email and click the link')), true);
  assert.equal(mentionsEmailConfirmation(page('Done')), false);
});

test('assertSafeInputs: only the company test identity, only a confirmed live run', () => {
  const ok = { testName: 'MPT TEST Spike Person', email: DEFAULT_EMAIL, listingUrl: 'https://www.spokeo.com/Some-Name/p123', confirmOwned: true };
  assert.doesNotThrow(() => assertSafeInputs(ok));
  assert.throws(() => assertSafeInputs({ ...ok, testName: 'Jane Smith' }), /MPT TEST/);
  assert.throws(() => assertSafeInputs({ ...ok, email: 'someone@gmail.com' }), /myprivacytool\.io/);
  assert.throws(() => assertSafeInputs({ ...ok, email: 'x@myprivacytool.io.evil.com' }), /myprivacytool\.io/);
  assert.throws(() => assertSafeInputs({ ...ok, confirmOwned: false }), /--confirm-owned/);
  assert.throws(() => assertSafeInputs({ ...ok, listingUrl: undefined }), /listing-url/);
  assert.throws(() => assertSafeInputs({ ...ok, listingUrl: 'https://evil-spokeo.com/p' }), /spokeo\.com/);
  assert.throws(() => assertSafeInputs({ ...ok, listingUrl: 'http://www.spokeo.com/p' }), /https/);
  assert.doesNotThrow(() => assertSafeInputs({ testName: 'MPT TEST x', email: DEFAULT_EMAIL, dryRun: true }));
});

test('the delay floor between requests is 2 seconds', () => assert.equal(MIN_DELAY_MS, 2000));

function findChromium() {
  const require = createRequire(import.meta.url);
  for (const id of ['@playwright/test', 'playwright']) { try { return require(id).chromium; } catch { /* next */ } }
  return null;
}
async function canLaunch(chromium) {
  if (!chromium) return false;
  try { const b = await chromium.launch({ headless: true, executablePath: process.env.MPT_SPIKE_CHROMIUM || undefined }); await b.close(); return true; } catch { return false; }
}
const chromium = findChromium();
const browserOk = await canLaunch(chromium);
const dry = async (scenario) => {
  const outDir = mkdtempSync(join(tmpdir(), `removal-spike-${scenario}-`));
  return { outDir, ...(await runDryRun({ scenario, outDir, chromium })) };
};

for (const [scenario, outcome, submitted] of [['removed', 'removed', 1], ['still-listed', 'listed', 1], ['captcha', 'blocked', 0], ['login-wall', 'blocked', 0]]) {
  test(`dry run, scenario ${scenario} => ${outcome}`, { skip: !browserOk && 'Chromium not available here' }, async () => {
    const { result, requests, outDir } = await dry(scenario);
    assert.equal(result.outcome, outcome);
    assert.equal(requests.filter((r) => r.method === 'POST').length, submitted, 'exactly one submission, or none when blocked');
    assert.ok(result.requests.every((r) => /^(http:\/\/127\.0\.0\.1:|data:|about:)/.test(r.url)), 'dry run never leaves localhost');
    assert.equal(typeof result.wallClockMs, 'number');
    assert.equal(result.browserMsUsed, null, 'no X-Browser-Ms-Used outside Browser Run');
    for (const s of result.steps) {
      assert.match(s.screenshotSha256, /^[0-9a-f]{64}$/);
      assert.ok(existsSync(join(outDir, `${s.name}.png`)), s.name);
    }
  });
}

test('dry run writes before and after screenshots, HTML and result.json', { skip: !browserOk && 'Chromium not available here' }, async () => {
  const outDir = mkdtempSync(join(tmpdir(), 'removal-spike-artefacts-'));
  const { result } = await runDryRun({ scenario: 'removed', outDir, chromium });
  for (const f of ['1-before-listing.png', '1-before-listing.html', '3-submit.png', '4-refetch-listing.png', '4-refetch-listing.html', 'result.json']) assert.ok(existsSync(join(outDir, f)), f);
  const saved = JSON.parse(readFileSync(join(outDir, 'result.json'), 'utf8'));
  assert.equal(saved.outcome, 'removed');
  assert.equal(saved.awaitingEmailConfirmation, true);
  assert.deepEqual(saved.steps.map((s) => s.name), ['1-before-listing', '2-optout-form', '3-submit', '4-refetch-listing']);
  assert.equal(result.dryRun, true);
});

console.log('removal-spike.test.mjs loaded');
