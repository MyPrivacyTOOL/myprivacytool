#!/usr/bin/env node
// MPC-11665 spike (feature F4, parent MPC-9821): can a headless browser submit ONE real opt-out, and can a re-fetch tell listed from removed?
// Throwaway proof of concept. Not wired into CI beyond the dry-run test. Not behind a product route. See README.md.
//
// This file is the engine plus a DRY-RUN-ONLY command line (local fake broker, no internet):
//   node scripts/removal-spike/run.mjs --dry-run [--scenario removed|still-listed|captcha|login-wall] [--detect-only]
// Live runs go through spokeo.mjs, which reads SPIKE_* environment variables.
//
// Hard rules, enforced below: one attempt, one submission, one fetch before and one after, >=2s between requests, no parallelism,
// no proxy rotation, no fingerprint spoofing, no solving of anything. CAPTCHA / login wall / ID upload => stop, outcome `blocked`.
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { classifyListing, detectBlock, mentionsEmailConfirmation, readSignals } from './verdict.mjs';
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

/**
 * Refuse anything that is not safe. Throws with a plain reason.
 * Submitted to the broker: only the listing URL and a company-owned email. The name/city are used locally to recognise the page.
 * Live runs need a consent line from the data subject (their own profile, or a colleague who agrees). It cannot be verified here.
 */
export function assertSafeInputs({ email, listingUrl, dryRun, consent, testName }) {
  if (!String(email ?? '').toLowerCase().endsWith(OWN_EMAIL_DOMAIN)) throw new Error(`email must be a ${OWN_EMAIL_DOMAIN} address the company owns`);
  if (dryRun) {
    if (!/\bMPT TEST\b/.test(testName ?? '')) throw new Error('the dry-run fixture name must contain "MPT TEST"');
    return;
  }
  if (String(consent ?? '').trim().length < 8) throw new Error('a consent line is required (SPIKE_CONSENT): who the data subject is and that they agree, e.g. "Chris, own profile, 2026-11-29"');
  let u;
  try { u = new URL(listingUrl); } catch { throw new Error('SPIKE_LISTING_URL is required for a live run and must be a URL'); }
  if (u.protocol !== 'https:' || !/(^|\.)spokeo\.com$/.test(u.hostname)) throw new Error('SPIKE_LISTING_URL must be an https spokeo.com URL');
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
 * detectOnly: fetch the listing once, classify, stop. Nothing is submitted and the form is never opened.
 * @param {{listingUrl: string, optOutUrl: string, name: string, city?: string, email: string, outDir: string, delayMs?: number, dryRun?: boolean, detectOnly?: boolean, consent?: string, chromium?: any, cdpUrl?: string}} o
 */
export async function runSpike(o) {
  const delayMs = o.dryRun ? (o.delayMs ?? MIN_DELAY_MS) : Math.max(o.delayMs ?? MIN_DELAY_MS, MIN_DELAY_MS);
  const identifiers = [o.name, o.city].filter(Boolean);
  mkdirSync(o.outDir, { recursive: true });
  const chromium = o.chromium ?? loadChromium();
  const startedAt = iso();
  const t0 = Date.now();
  const steps = [];
  const requestLog = [];
  let browserMsUsed = null;
  let firstNav = true;

  const browser = o.cdpUrl ? await chromium.connectOverCDP(o.cdpUrl) : await chromium.launch({ headless: true, executablePath: process.env.MPT_SPIKE_CHROMIUM || undefined });
  const result = {
    task: 'MPC-11665', recipe: RECIPE, dryRun: !!o.dryRun, detectOnly: !!o.detectOnly, startedAt, outcome: 'unknown', reasons: [],
    signals: null, wall: null, steps, awaitingEmailConfirmation: null, consentLine: o.consent ?? null,
  };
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
    const hitWall = (kind, step) => { result.wall = { kind, step }; };
    const readListing = (cap) => {
      cap.step.verdict = classifyListing({ status: cap.status, html: cap.html, identifiers });
      cap.step.signals = readSignals({ status: cap.status, html: cap.html, identifiers });
      result.signals = cap.step.signals;
      return cap.step.verdict;
    };

    // 1. Before: is the person listed?
    const before = await navigate('1-before-listing', o.listingUrl);
    const beforeVerdict = readListing(before);
    if (beforeVerdict.verdict === 'blocked') hitWall(beforeVerdict.reasons[0], before.step.name);
    if (beforeVerdict.verdict !== 'listed') { finish(beforeVerdict.verdict, ['nothing_submitted', ...beforeVerdict.reasons]); return result; }
    if (o.detectOnly) { finish('listed', ['detect_only_nothing_submitted', ...beforeVerdict.reasons]); return result; }

    // 2. The opt-out form. A CAPTCHA, login wall, ID upload or HTTP wall here ends the run as `blocked`. We do not touch it.
    const form = await navigate('2-optout-form', o.optOutUrl);
    const formBlock = detectBlock({ status: form.status, html: form.html });
    form.step.block = formBlock;
    if (formBlock.blocked) { hitWall(formBlock.kinds[0], form.step.name); finish('blocked', ['nothing_submitted', ...formBlock.kinds]); return result; }

    // 3. Fill and submit exactly once.
    const urlField = page.locator('input[type=url], input[name*=url i], input[placeholder*=url i]').first();
    const emailField = page.locator('input[type=email], input[name*=email i]').first();
    const submit = page.getByRole('button', { name: /opt.?out|submit|remove/i }).first();
    if (!(await urlField.count()) || !(await emailField.count()) || !(await submit.count())) {
      hitWall('form_fields_not_found', form.step.name); finish('unknown', ['nothing_submitted', 'form_fields_not_found']); return result;
    }
    await urlField.fill(o.listingUrl);
    await emailField.fill(o.email);
    const submitAt = iso();
    await Promise.all([page.waitForLoadState('domcontentloaded', { timeout: 30000 }).catch(() => {}), submit.click()]);
    const sent = await capture('3-submit', submitAt, 0);
    sent.step.block = detectBlock({ status: 0, html: sent.html });
    result.awaitingEmailConfirmation = mentionsEmailConfirmation(sent.html);
    if (sent.step.block.blocked) { hitWall(sent.step.block.kinds[0], sent.step.name); finish('blocked', ['submitted_then_blocked', ...sent.step.block.kinds]); return result; }

    // 4. After: re-fetch the same listing once.
    const after = await navigate('4-refetch-listing', o.listingUrl);
    const afterVerdict = readListing(after);
    if (afterVerdict.verdict === 'blocked') hitWall(afterVerdict.reasons[0], after.step.name);
    finish(afterVerdict.verdict, afterVerdict.reasons);
    return result;
  } finally {
    await browser.close().catch(() => {});
    const durationMs = Date.now() - t0;
    Object.assign(result, {
      finishedAt: iso(),
      durationMs,
      browserMsUsed, // null unless a response carried X-Browser-Ms-Used (only meaningful via Cloudflare Browser Run, untested here)
      estimatedBrowserCostUsd: Number(((durationMs / 3.6e6) * BROWSER_HOUR_USD).toFixed(6)),
      requests: requestLog,
    });
    writeFileSync(join(o.outDir, 'result.json'), JSON.stringify(result, null, 2));
  }
}

/** The four lines to paste back. No personal data in them. */
export function summaryLines(r) {
  const s = r.signals;
  return [
    `outcome: ${r.outcome} (${r.reasons.join(', ')})`,
    s ? `signals (last listing fetch): http=${s.http} content=${s.content} agreed=${s.agreed ? 'yes' : 'no'} (two readings of one fetch, not independent)` : 'signals (last listing fetch): none (no listing page was read)',
    `durationMs: ${r.durationMs}`,
    `wall: ${r.wall ? `${r.wall.kind} at ${r.wall.step}` : 'none'}`,
  ];
}

/** Run against the local fixture broker. No internet. */
export async function runDryRun({ scenario = 'removed', outDir, delayMs = 0, detectOnly = false, chromium }) {
  const server = await startFixtureServer(scenario);
  try {
    const result = await runSpike({
      listingUrl: `${server.baseUrl}/profile`, optOutUrl: `${server.baseUrl}/optout`,
      name: FIXTURE_NAME, city: FIXTURE_CITY, email: DEFAULT_EMAIL, outDir, delayMs, dryRun: true, detectOnly, chromium,
    });
    return { result, requests: server.requests };
  } finally { await server.close(); }
}

async function main() {
  const { values: v } = parseArgs({ options: {
    'dry-run': { type: 'boolean' }, scenario: { type: 'string' }, 'detect-only': { type: 'boolean' }, out: { type: 'string' },
  } });
  if (!v['dry-run']) throw new Error('run.mjs is dry-run only (--dry-run). Live runs: SPIKE_* environment variables and scripts/removal-spike/spokeo.mjs, see README.md');
  assertSafeInputs({ testName: FIXTURE_NAME, email: DEFAULT_EMAIL, dryRun: true });
  const outDir = resolve(v.out ?? join(fileURLToPath(new URL('.', import.meta.url)), 'out', iso().replace(/[:.]/g, '-')));
  const { result } = await runDryRun({ scenario: v.scenario ?? 'removed', outDir, delayMs: MIN_DELAY_MS, detectOnly: !!v['detect-only'] }); // same pacing as a live run; tests pass 0
  console.log(summaryLines(result).join('\n'));
  console.error(`artefacts: ${outDir}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(`removal-spike: ${e.message}`); process.exit(1); });
}
