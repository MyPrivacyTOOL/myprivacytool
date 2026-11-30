// MPC-11671: the signed receipt and its read-only page. node --test, fixtures only, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { buildReceipt, signReceipt, verifyReceipt, renderReceiptHtml, handleReceiptRequest, receiptStatus } from '../lib/receipt.js';
import { importSigningKey } from '../../../shared/signed-report/signing.ts';

const LISTING = 'https://www.example-broker.test/people/jane-doe/123';
const sha = (b) => createHash('sha256').update(b).digest('hex');

const key = await importSigningKey(Buffer.from(randomBytes(32)).toString('base64'));
const trusted = [Buffer.from(key.publicKeyRaw).toString('base64url')];

const ev = (check_index, phase, artifact, bytes, extra = {}) => ({ case_id: 'case-1', check_index, phase, artifact, captured_at: `2026-01-0${check_index + 1}T00:00:00.000Z`, sha256: sha(bytes), http_status: 200, r2_key: `removal/case-1/${check_index}-${phase}-${artifact}`, missing_reason: null, ...extra });
const BEFORE = [ev(0, 'before', 'screenshot', 'b-shot'), ev(0, 'before', 'html', 'b-html')];
const baseCase = (state, extra = {}) => ({ case_id: 'case-1', broker_name: 'Example Broker', listing_url: LISTING, recipe_id: 'spokeo', recipe_version: 1, state, submitted_at: '2026-01-01T00:00:00.000Z', ...extra });
const REMOVED_CHECK = { check_index: 1, checked_at: '2026-01-15T06:00:00.000Z', verdict: 'removed', signals: ['page_content', 'search_result'] };
const AFTER = [...BEFORE, ev(1, 'after', 'screenshot', 'a-shot'), ev(1, 'after', 'html', 'a-html')];

test('receipt for a case in submitted renders unconfirmed and never the word removed', async () => {
  const receipt = buildReceipt({ caseRow: baseCase('submitted'), checks: [], evidence: BEFORE });
  assert.equal(receipt.status, 'unconfirmed');
  const signed = await signReceipt(receipt, key, { now: new Date('2026-01-02T00:00:00.000Z') });
  const html = renderReceiptHtml(signed, await verifyReceipt(signed, trusted));
  assert.match(html, /unconfirmed/i);
  assert.doesNotMatch(html, /removed/i);
  assert.doesNotMatch(JSON.stringify(signed), /removed/i);
  assert.match(html, /2026-01-15T00:00:00\.000Z/); // the first re-check date is on the page
  assert.match(html, new RegExp(sha('b-shot')));
});

test('receipt for a case that ends unknown or still_listed is unconfirmed, says why, and never says removed', async () => {
  const unknownCheck = { check_index: 1, checked_at: '2026-01-15T06:00:00.000Z', verdict: 'unknown', signals: [] };
  const unknownEv = [...BEFORE, ev(1, 'after', 'screenshot', 'a-shot', { r2_key: null, missing_reason: 'r2_not_provisioned' })];
  const r = buildReceipt({ caseRow: baseCase('recheck_due'), checks: [unknownCheck], evidence: unknownEv });
  assert.equal(r.status, 'unconfirmed');
  assert.equal(r.state, 'recheck_due');
  assert.deepEqual(r.recheck_dates.scheduled, ['2026-01-31T00:00:00.000Z']);
  const signed = await signReceipt(r, key);
  const html = renderReceiptHtml(signed, await verifyReceipt(signed, trusted));
  assert.match(html, /could not get two independent signals/);
  assert.match(html, /not stored \(r2_not_provisioned\)/);
  assert.doesNotMatch(html, /removed/i);

  const sl = buildReceipt({ caseRow: baseCase('still_listed'), checks: [{ ...unknownCheck, verdict: 'listed' }], evidence: BEFORE });
  assert.equal(sl.status, 'unconfirmed');
  assert.match(sl.statement, /still found/);
  assert.doesNotMatch(JSON.stringify(sl), /removed/i);
});

test('only a latest check that names both signals prints removed; a stored removed state alone is downgraded', () => {
  const good = buildReceipt({ caseRow: baseCase('removed'), checks: [REMOVED_CHECK], evidence: AFTER });
  assert.equal(good.status, 'removed');
  assert.deepEqual(good.recheck_dates.scheduled, ['2026-01-31T00:00:00.000Z']); // decision 7: a removed case is re-checked, not closed
  assert.deepEqual(good.checks[0].signals, ['page_content', 'search_result']);
  for (const bad of [
    { ...REMOVED_CHECK, signals: ['page_content'] },
    { ...REMOVED_CHECK, signals: ['page_content', 'page_content'] },
    { ...REMOVED_CHECK, signals: [] },
    { ...REMOVED_CHECK, verdict: 'unknown' },
  ]) assert.equal(receiptStatus(baseCase('removed'), [bad]), 'unconfirmed', JSON.stringify(bad));
  assert.equal(receiptStatus(baseCase('removed'), []), 'unconfirmed');
});

test('a receipt signature verifies with the existing scheme, and fails if one evidence hash is altered', async () => {
  const receipt = buildReceipt({ caseRow: baseCase('removed'), checks: [REMOVED_CHECK], evidence: AFTER });
  const signed = await signReceipt(receipt, key, { now: new Date('2026-01-15T07:00:00.000Z') });
  assert.equal(signed.signature.alg, 'Ed25519');
  assert.equal(signed.signature.issuer, 'MyPrivacyTOOL');

  const ok = await verifyReceipt(signed, trusted);
  assert.equal(ok.signature_valid, true);
  assert.equal(ok.issuer_key_trusted, true);
  assert.equal((await verifyReceipt(JSON.parse(JSON.stringify(signed)), trusted)).signature_valid, true); // survives a JSON round trip

  const tampered = structuredClone(signed);
  tampered.report.evidence[1].sha256 = sha('something else');
  assert.equal((await verifyReceipt(tampered, trusted)).signature_valid, false);

  const flipped = structuredClone(signed);
  flipped.report.status = 'unconfirmed';
  assert.equal((await verifyReceipt(flipped, trusted)).signature_valid, false);

  const foreign = await signReceipt(receipt, await importSigningKey(Buffer.from(randomBytes(32)).toString('base64')));
  const f = await verifyReceipt(foreign, trusted);
  assert.equal(f.signature_valid, true);
  assert.equal(f.issuer_key_trusted, false); // valid maths, not our key
});

test('the page handler: GET only, 404 when there is no receipt, flags a tampered receipt, never indexed', async () => {
  const signed = await signReceipt(buildReceipt({ caseRow: baseCase('submitted'), checks: [], evidence: BEFORE }), key);
  const ok = await handleReceiptRequest(new Request('https://x.test/receipt/t'), { loadSigned: async () => signed, trustedPublicKeys: trusted });
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('x-robots-tag'), /noindex/);
  assert.equal(ok.headers.get('cache-control'), 'no-store');
  assert.match(await ok.text(), /Signature: intact/);

  assert.equal((await handleReceiptRequest(new Request('https://x.test/receipt/t'), { loadSigned: async () => null })).status, 404);
  assert.equal((await handleReceiptRequest(new Request('https://x.test/receipt/t', { method: 'POST' }), { loadSigned: async () => signed })).status, 405);

  const tampered = structuredClone(signed);
  tampered.report.evidence[0].sha256 = 'f'.repeat(64);
  const bad = await handleReceiptRequest(new Request('https://x.test/receipt/t'), { loadSigned: async () => tampered, trustedPublicKeys: trusted });
  assert.match(await bad.text(), /does not match this receipt/);
});

test('page output escapes markup from stored values', async () => {
  const signed = await signReceipt(buildReceipt({ caseRow: baseCase('submitted', { listing_url: 'https://x.test/<script>alert(1)</script>' }), checks: [], evidence: [] }), key);
  const html = renderReceiptHtml(signed, await verifyReceipt(signed, trusted));
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /&lt;script&gt;/);
});
