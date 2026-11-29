// MPC-11665: dry-run test for the removal spike. No internet, no Spokeo. The browser part skips itself where Chromium is not installed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { classifyListing, detectBlock, mentionsEmailConfirmation, readSignals } from './verdict.mjs';
import { assertSafeInputs, runDryRun, summaryLines, MIN_DELAY_MS, DEFAULT_EMAIL } from './run.mjs';
import { parseSpikeEnv } from './spokeo.mjs';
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

test('readSignals: two readings of one fetch, never marked independent', () => {
  const listed = readSignals({ status: 200, html: page(`${FIXTURE_NAME} ${FIXTURE_CITY}`), identifiers: ids });
  assert.deepEqual(listed, { http: 'present', content: 'present', agreed: true, independent: false });
  const gone = readSignals({ status: 404, html: page('This profile is no longer available.'), identifiers: ids });
  assert.deepEqual([gone.http, gone.content, gone.agreed], ['gone', 'gone', true]);
  const bareGone = readSignals({ status: 404, html: page('x'), identifiers: ids });
  assert.deepEqual([bareGone.http, bareGone.content, bareGone.agreed], ['gone', 'unknown', false], 'a bare 404 is one signal, they disagree');
  const overlay = readSignals({ status: 200, html: `<div class="g-recaptcha"></div>${FIXTURE_NAME} ${FIXTURE_CITY}`, identifiers: ids });
  assert.deepEqual([overlay.http, overlay.content, overlay.agreed], ['present', 'blocked', false]);
  const wall = readSignals({ status: 403, html: '', identifiers: ids });
  assert.deepEqual([wall.http, wall.agreed], ['blocked', false], 'a bare 403 says blocked on status only');
  assert.equal(readSignals({ status: 302, html: '', identifiers: ids }).http, 'other');
});

test('mentionsEmailConfirmation reads page text only', () => {
  assert.equal(mentionsEmailConfirmation(page('Check your email and click the link')), true);
  assert.equal(mentionsEmailConfirmation(page('Done')), false);
});

test('assertSafeInputs: company email always, a consent line and a spokeo.com URL for live runs', () => {
  const live = { email: DEFAULT_EMAIL, listingUrl: 'https://www.spokeo.com/Some-Name/p123', consent: 'Chris, own profile, 2026-11-29' };
  assert.doesNotThrow(() => assertSafeInputs(live));
  assert.throws(() => assertSafeInputs({ ...live, email: 'someone@gmail.com' }), /myprivacytool\.io/);
  assert.throws(() => assertSafeInputs({ ...live, email: 'x@myprivacytool.io.evil.com' }), /myprivacytool\.io/);
  assert.throws(() => assertSafeInputs({ ...live, consent: undefined }), /consent/);
  assert.throws(() => assertSafeInputs({ ...live, consent: '   ' }), /consent/);
  assert.throws(() => assertSafeInputs({ ...live, consent: 'ok' }), /consent/);
  assert.throws(() => assertSafeInputs({ ...live, listingUrl: undefined }), /SPIKE_LISTING_URL/);
  assert.throws(() => assertSafeInputs({ ...live, listingUrl: 'https://evil-spokeo.com/p' }), /spokeo\.com/);
  assert.throws(() => assertSafeInputs({ ...live, listingUrl: 'http://www.spokeo.com/p' }), /https/);
  assert.doesNotThrow(() => assertSafeInputs({ testName: 'MPT TEST x', email: DEFAULT_EMAIL, dryRun: true }));
  assert.throws(() => assertSafeInputs({ testName: 'Jane Smith', email: DEFAULT_EMAIL, dryRun: true }), /MPT TEST/);
});

test('parseSpikeEnv: submitting needs SPIKE_ALLOW_SUBMIT=yes, detect-only does not, both need a consent line', () => {
  const env = { SPIKE_LISTING_URL: 'https://www.spokeo.com/Some-Name/p123', SPIKE_NAME: 'Some Name', SPIKE_CITY: 'Somewhere', SPIKE_CONSENT: 'Chris, own profile, 2026-11-29' };
  assert.throws(() => parseSpikeEnv(env, []), /SPIKE_ALLOW_SUBMIT=yes/);
  assert.throws(() => parseSpikeEnv({ ...env, SPIKE_ALLOW_SUBMIT: 'true' }, []), /SPIKE_ALLOW_SUBMIT=yes/, 'only the exact word yes');
  const detect = parseSpikeEnv(env, ['--detect-only']);
  assert.deepEqual([detect.detectOnly, detect.email, detect.city, detect.name], [true, DEFAULT_EMAIL, 'Somewhere', 'Some Name']);
  const submit = parseSpikeEnv({ ...env, SPIKE_ALLOW_SUBMIT: 'yes', SPIKE_EMAIL: 'hello@myprivacytool.io' }, []);
  assert.equal(submit.detectOnly, false);
  assert.throws(() => parseSpikeEnv({ ...env, SPIKE_CONSENT: '' }, ['--detect-only']), /consent/);
  assert.throws(() => parseSpikeEnv({ ...env, SPIKE_NAME: '' }, ['--detect-only']), /SPIKE_NAME/);
  assert.throws(() => parseSpikeEnv({ ...env, SPIKE_ALLOW_SUBMIT: 'yes', SPIKE_EMAIL: 'me@gmail.com' }, []), /myprivacytool\.io/);
  assert.throws(() => parseSpikeEnv({ ...env, SPIKE_LISTING_URL: 'https://example.com/x' }, ['--detect-only']), /spokeo\.com/);
});

test('summaryLines: exactly four lines, no listing URL, name or city in them', () => {
  const lines = summaryLines({ outcome: 'blocked', reasons: ['captcha'], signals: { http: 'present', content: 'blocked', agreed: false }, durationMs: 1234, wall: { kind: 'captcha', step: '2-optout-form' } });
  assert.equal(lines.length, 4);
  assert.deepEqual(lines.map((l) => l.split(/[:(]/)[0].trim()), ['outcome', 'signals', 'durationMs', 'wall']);
  assert.match(lines[3], /captcha at 2-optout-form/);
  assert.match(summaryLines({ outcome: 'listed', reasons: [], signals: null, durationMs: 1, wall: null })[3], /none/);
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
const dry = async (scenario, extra = {}) => {
  const outDir = mkdtempSync(join(tmpdir(), `removal-spike-${scenario}-`));
  return { outDir, ...(await runDryRun({ scenario, outDir, chromium, ...extra })) };
};

for (const [scenario, outcome, submitted, wall] of [
  ['removed', 'removed', 1, null],
  ['still-listed', 'listed', 1, null],
  ['captcha', 'blocked', 0, { kind: 'captcha', step: '2-optout-form' }],
  ['login-wall', 'blocked', 0, { kind: 'login_wall', step: '1-before-listing' }],
]) {
  test(`dry run, scenario ${scenario} => ${outcome}`, { skip: !browserOk && 'Chromium not available here' }, async () => {
    const { result, requests, outDir } = await dry(scenario);
    assert.equal(result.outcome, outcome);
    assert.deepEqual(result.wall, wall);
    assert.equal(requests.filter((r) => r.method === 'POST').length, submitted, 'exactly one submission, or none when blocked');
    assert.ok(result.requests.every((r) => /^(http:\/\/127\.0\.0\.1:|data:|about:)/.test(r.url)), 'dry run never leaves localhost');
    assert.equal(typeof result.durationMs, 'number');
    assert.equal(result.browserMsUsed, null, 'no X-Browser-Ms-Used outside Browser Run');
    assert.ok(result.signals, 'signals recorded from the last listing page read');
    for (const s of result.steps) {
      assert.match(s.screenshotSha256, /^[0-9a-f]{64}$/);
      assert.ok(existsSync(join(outDir, `${s.name}.png`)), s.name);
    }
  });
}

test('dry run, detect-only: one fetch of the listing, no form, no submission', { skip: !browserOk && 'Chromium not available here' }, async () => {
  const { result, requests } = await dry('removed', { detectOnly: true });
  assert.equal(result.outcome, 'listed');
  assert.ok(result.reasons.includes('detect_only_nothing_submitted'));
  assert.deepEqual(requests, [{ method: 'GET', path: '/profile' }], 'one GET of the listing and nothing else');
  assert.deepEqual(result.steps.map((s) => s.name), ['1-before-listing']);
  assert.deepEqual([result.signals.http, result.signals.content, result.signals.agreed], ['present', 'present', true]);
  assert.equal(result.wall, null);
});

test('dry run writes before and after screenshots, HTML and result.json', { skip: !browserOk && 'Chromium not available here' }, async () => {
  const outDir = mkdtempSync(join(tmpdir(), 'removal-spike-artefacts-'));
  const { result } = await runDryRun({ scenario: 'removed', outDir, chromium });
  for (const f of ['1-before-listing.png', '1-before-listing.html', '3-submit.png', '4-refetch-listing.png', '4-refetch-listing.html', 'result.json']) assert.ok(existsSync(join(outDir, f)), f);
  const saved = JSON.parse(readFileSync(join(outDir, 'result.json'), 'utf8'));
  assert.equal(saved.outcome, 'removed');
  assert.equal(saved.awaitingEmailConfirmation, true);
  assert.deepEqual(saved.steps.map((s) => s.name), ['1-before-listing', '2-optout-form', '3-submit', '4-refetch-listing']);
  assert.deepEqual([saved.signals.http, saved.signals.content, saved.signals.agreed], ['gone', 'gone', true]);
  assert.equal(result.dryRun, true);
});

console.log('removal-spike.test.mjs loaded');
