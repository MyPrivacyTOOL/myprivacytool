#!/usr/bin/env node
// MPC-11665 spike: the live entry point. Reads SPIKE_* environment variables. Run it from a machine with ordinary internet.
//
//   B only, no form interaction (one fetch of one page):
//     SPIKE_LISTING_URL=... SPIKE_NAME=... SPIKE_CITY=... SPIKE_CONSENT="..." node scripts/removal-spike/spokeo.mjs --detect-only
//   A + B + C, one submission with the company email, then one re-fetch:
//     SPIKE_ALLOW_SUBMIT=yes SPIKE_LISTING_URL=... SPIKE_NAME=... SPIKE_CITY=... SPIKE_EMAIL=hello@myprivacytool.io SPIKE_CONSENT="..." node scripts/removal-spike/spokeo.mjs
//
// Prints exactly four lines on stdout (outcome, signals, durationMs, wall). Artefacts (screenshots, HTML, result.json) go to
// scripts/removal-spike/out/<timestamp>/ (git-ignored: they contain the listing) and the path is printed on stderr.
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runSpike, assertSafeInputs, summaryLines, DEFAULT_EMAIL, LIVE_OPTOUT_URL } from './run.mjs';

/** Pure: environment and argv in, validated options out. Throws a plain reason when something is missing or unsafe. */
export function parseSpikeEnv(env, argv) {
  const detectOnly = argv.includes('--detect-only');
  if (!detectOnly && env.SPIKE_ALLOW_SUBMIT !== 'yes') {
    throw new Error('refusing to submit: set SPIKE_ALLOW_SUBMIT=yes to submit once, or pass --detect-only to fetch the listing once without touching the form');
  }
  const opts = {
    listingUrl: env.SPIKE_LISTING_URL, name: (env.SPIKE_NAME ?? '').trim(), city: (env.SPIKE_CITY ?? '').trim() || undefined,
    email: env.SPIKE_EMAIL || DEFAULT_EMAIL, consent: env.SPIKE_CONSENT, detectOnly,
  };
  if (!opts.name) throw new Error('SPIKE_NAME is required: the name on the listing, used locally to recognise the page');
  assertSafeInputs({ email: opts.email, listingUrl: opts.listingUrl, consent: opts.consent, dryRun: false });
  return opts;
}

async function main() {
  const o = parseSpikeEnv(process.env, process.argv.slice(2));
  const outDir = resolve(process.env.SPIKE_OUT ?? join(fileURLToPath(new URL('.', import.meta.url)), 'out', new Date().toISOString().replace(/[:.]/g, '-')));
  const result = await runSpike({ ...o, optOutUrl: LIVE_OPTOUT_URL, outDir, cdpUrl: process.env.MPT_SPIKE_CDP_URL });
  console.log(summaryLines(result).join('\n'));
  console.error(`artefacts: ${outDir}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(`removal-spike: ${e.message}`); process.exit(1); });
}
