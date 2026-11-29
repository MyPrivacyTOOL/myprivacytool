#!/usr/bin/env node
// MPC-11665 spike (feature F4, parent MPC-9821): can a headless browser submit ONE real opt-out, and can a re-fetch tell listed from removed?
// Throwaway proof of concept. Not wired into CI beyond the dry-run test. Not behind a product route. See README.md.
//
//   node scripts/removal-spike/run.mjs --dry-run [--scenario removed|still-listed|captcha|login-wall]
//   node scripts/removal-spike/run.mjs --listing-url <spokeo profile url> --test-name "MPT TEST ..." --city <city> --confirm-owned
//
// Hard rules, enforced below: one attempt, one submission, one fetch before and one after, >=2s between requests, no parallelism,
// no proxy rotation, no fingerprint spoofing, no solving of anything. CAPTCHA / login wall / ID upload => stop, outcome `blocked`.
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { classifyListing, detectBlock, mentionsEmailConfirmation } from './verdict.mjs';
import { startFixtureServer, FIXTURE_NAME, FIXTURE_CITY } from './fixture-server.mjs';

export const RECIPE = { id: 'spokeo', version: 0, note: 'spike, selectors are generic guesses and unverified against the live form' };
export const MIN_DELAY_MS = 2000;
export const OWN_EMAIL_DOMAIN = '@myprivacytool.io';
export const DEFAULT_EMAIL = 'hello@myprivacytool.io';
export const LIVE_OPTOUT_URL = 'https://www.spokeo.com/optout';
const BROWSER_HOUR_USD = 0.09; // Cloudflare Browser Run, Workers Paid, per the build spec. An estimate from wall-clock, not a bill.

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const iso = () => new Date().toISOString();

/** Refuse anything that is not the company's own test identity. Throws with a plain reason. */
export function assertSafeInputs({ testName, email, listingUrl, dryRun, confirmOwned }) {
  if (!/\bMPT TEST\b/.test(testName ?? '')) throw new Error('--test-name must contain "MPT TEST" so the record is clearly internal');
  if (!String(email ?? '').toLowerCase().endsWith(OWN_EMAIL_DOMAIN)) throw new Error(`--email must be a ${OWN_EMAIL_DOMAIN} address the company owns`);
  if (dryRun) return;
  if (!confirmOwned) throw new Error('live run needs --confirm-owned: the listing URL must be a profile of the company test identity, never a third party');
  let u;
  try { u = new URL(listingUrl); } catch { throw new Error('--listing-url is required for a live run and must be a URL'); }
  if (u.protocol !== 'https:' || !/(^|\.)spokeo\.com$/.test(u.hostname)) throw new Error('--listing-url must be an https spokeo.com URL');
}

function loadChromium() {
  const require = createRequire(import.meta.url);
  for (const id of ['@playwright/test', 'playwright']) {
    try { return require(id).chromium; } catch { /* try the next one */ }
  }
  throw new Error('Playwright is not installed (@playwright/test is a repo dependency: run npm ci)');
}

/**
 * Run the spike. Resolves with the result object (also written to <outDir>/result.json). Never throws for a `blocked` outcome.
 * @param {{listingUrl: string, optOutUrl: string, testName: string, city?: string, email: string, outDir: string, delayMs?: number, dryRun?: boolean, chromium?: any, cdpUrl?: string}} o
 */
export async function runSpike(o) {
  const delayMs = o.dryRun ? (o.delayMs ?? MIN_DELAY_MS) : Math.max(o.delayMs ?? MIN_DELAY_MS, MIN_DELAY_MS);
  const identifiers = [o.testName, o.city].filter(Boolean);
  mkdirSync(o.outDir, { recursive: true });
  const chromium = o.chromium ?? loadChromium();
  const startedAt = iso();
  const t0 = Date.now();
  const steps = [];
  const requestLog = [];
  let browserMsUsed = null;
  let firstNav = true;

  const browser = o.cdpUrl ? await chromium.connectOverCDP(o.cdpUrl) : await chromium.launch({ headless: true, executablePath: process.env.MPT_SPIKE_CHROMIUM || undefined });
  const result = { task: 'MPC-11665', recipe: RECIPE, dryRun: !!o.dryRun, startedAt, outcome: 'unknown', reasons: [], steps, awaitingEmailConfirmation: null };
  try {
    const context = await browser.newContext(); // default fingerprint on purpose: no spoofing
    const page = await context.newPage();
    page.on('request', (r) => requestLog.push({ at: iso(), method: r.method(), url: r.url() }));
    page.on('response', (r) => { const v = r.headers()['x-browser-ms-used']; if (v && browserMsUsed === null) browserMsUsed = Number(v); });

    const navigate = async (name, url) => {
      if (!firstNav) await sleep(delayMs);
      firstNav = false;
      const at = iso();
      const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      return capture(name, at, resp?.status() ?? 0);
    };
    const capture = async (name, at, status) => {
      const html = await page.content();
      const png = await page.screenshot({ fullPage: true });
      writeFileSync(join(o.outDir, `${name}.html`), html);
      writeFileSync(join(o.outDir, `${name}.png`), png);
      const step = { name, at, url: page.url(), status, htmlSha256: sha256(html), screenshotSha256: sha256(png) };
      steps.push(step);
      return { step, html, status };
    };
    const finish = (outcome, reasons) => { result.outcome = outcome; result.reasons = reasons; };

    // 1. Before: is the test identity listed?
    const before = await navigate('1-before-listing', o.listingUrl);
    const beforeVerdict = classifyListing({ status: before.status, html: before.html, identifiers });
    before.step.verdict = beforeVerdict;
    if (beforeVerdict.verdict !== 'listed') { finish(beforeVerdict.verdict, ['nothing_submitted', ...beforeVerdict.reasons]); return result; }

    // 2. The opt-out form. A CAPTCHA, login wall or ID step here ends the run as `blocked`. We do not touch it.
    const form = await navigate('2-optout-form', o.optOutUrl);
    const formBlock = detectBlock({ status: form.status, html: form.html });
    form.step.block = formBlock;
    if (formBlock.blocked) { finish('blocked', ['nothing_submitted', ...formBlock.kinds]); return result; }

    // 3. Fill and submit exactly once.
    const urlField = page.locator('input[type=url], input[name*=url i], input[placeholder*=url i]').first();
    const emailField = page.locator('input[type=email], input[name*=email i]').first();
    const submit = page.getByRole('button', { name: /opt.?out|submit|remove/i }).first();
    if (!(await urlField.count()) || !(await emailField.count()) || !(await submit.count())) { finish('unknown', ['nothing_submitted', 'form_fields_not_found']); return result; }
    await urlField.fill(o.listingUrl);
    await emailField.fill(o.email);
    const submitAt = iso();
    await Promise.all([page.waitForLoadState('domcontentloaded', { timeout: 30000 }).catch(() => {}), submit.click()]);
    const sent = await capture('3-submit', submitAt, 0);
    sent.step.block = detectBlock({ status: 0, html: sent.html });
    result.awaitingEmailConfirmation = mentionsEmailConfirmation(sent.html);
    if (sent.step.block.blocked) { finish('blocked', ['submitted_then_blocked', ...sent.step.block.kinds]); return result; }

    // 4. After: re-fetch the same listing once.
    const after = await navigate('4-refetch-listing', o.listingUrl);
    const afterVerdict = classifyListing({ status: after.status, html: after.html, identifiers });
    after.step.verdict = afterVerdict;
    finish(afterVerdict.verdict, afterVerdict.reasons);
    return result;
  } finally {
    await browser.close().catch(() => {});
    const wallClockMs = Date.now() - t0;
    Object.assign(result, {
      finishedAt: iso(),
      wallClockMs,
      browserMsUsed, // null unless a response carried X-Browser-Ms-Used (only meaningful via Cloudflare Browser Run, untested here)
      estimatedBrowserCostUsd: Number(((wallClockMs / 3.6e6) * BROWSER_HOUR_USD).toFixed(6)),
      requests: requestLog,
    });
    writeFileSync(join(o.outDir, 'result.json'), JSON.stringify(result, null, 2));
  }
}

/** Run against the local fixture broker. No internet. */
export async function runDryRun({ scenario = 'removed', outDir, delayMs = 0, chromium }) {
  const server = await startFixtureServer(scenario);
  try {
    const result = await runSpike({
      listingUrl: `${server.baseUrl}/profile`, optOutUrl: `${server.baseUrl}/optout`,
      testName: FIXTURE_NAME, city: FIXTURE_CITY, email: DEFAULT_EMAIL, outDir, delayMs, dryRun: true, chromium,
    });
    return { result, requests: server.requests };
  } finally { await server.close(); }
}

async function main() {
  const { values: v } = parseArgs({ options: {
    'dry-run': { type: 'boolean' }, scenario: { type: 'string' }, 'listing-url': { type: 'string' }, 'test-name': { type: 'string' },
    city: { type: 'string' }, email: { type: 'string', default: DEFAULT_EMAIL }, out: { type: 'string' }, 'confirm-owned': { type: 'boolean' },
  } });
  const outDir = resolve(v.out ?? join(fileURLToPath(new URL('.', import.meta.url)), 'out', iso().replace(/[:.]/g, '-')));
  let report;
  if (v['dry-run']) {
    assertSafeInputs({ testName: FIXTURE_NAME, email: v.email, dryRun: true });
    report = (await runDryRun({ scenario: v.scenario ?? 'removed', outDir, delayMs: MIN_DELAY_MS })).result; // same pacing as a live run; tests pass 0
  } else {
    assertSafeInputs({ testName: v['test-name'], email: v.email, listingUrl: v['listing-url'], dryRun: false, confirmOwned: v['confirm-owned'] });
    report = await runSpike({ listingUrl: v['listing-url'], optOutUrl: LIVE_OPTOUT_URL, testName: v['test-name'], city: v.city, email: v.email, outDir, cdpUrl: process.env.MPT_SPIKE_CDP_URL });
  }
  console.log(JSON.stringify({ outcome: report.outcome, reasons: report.reasons, wallClockMs: report.wallClockMs, browserMsUsed: report.browserMsUsed, outDir }, null, 2));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(`removal-spike: ${e.message}`); process.exit(1); });
}
