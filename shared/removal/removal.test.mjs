// MPC-11671 (F4): tests for the two-signal rule, the schedule, evidence rows, the re-check run and the signed receipt.
// Fixtures only, no network. Run: node --test shared/removal/removal.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { decideRemoval, profileUrlSignal, signalsConfirmRemoval } from './twoSignal.mjs';
import { nextCheckAt, recheckDates, addMonthsUTC } from './schedule.mjs';
import { storeEvidence, evidenceKey, EVIDENCE_REASON } from './evidence.mjs';
import { runDueRechecks, checkEventKey, RECHECKABLE_STATES } from './recheck.mjs';
import { buildReceipt, signReceipt, verifyReceipt, renderReceiptHtml, handleReceiptRequest, receiptStatus } from './receipt.mjs';
import { importSigningKey } from '../signed-report/signing.ts';

const LISTING = 'https://www.example-broker.test/people/jane-doe/123';

// ---------- two-signal rule ----------

test('two signals agree: listing page gone + search result absent -> removed', () => {
  const d = decideRemoval({ listingPage: { result: 'gone' }, second: { kind: 'search_absence', result: 'gone' } });
  assert.equal(d.state, 'removed');
  assert.equal(d.rule, 'both_gone');
  assert.deepEqual(d.signals, { listing_page: 'gone', second: { kind: 'search_absence', result: 'gone' } });
});

test('two signals agree: listing page gone + profile URL 404 or 410 -> removed', () => {
  for (const status of [404, 410]) {
    const d = decideRemoval({ listingPage: { result: 'gone', url: 'https://x.test/search?q=jane' }, second: { kind: 'profile_http_gone', result: profileUrlSignal(status), url: LISTING } });
    assert.equal(d.state, 'removed', `status ${status}`);
  }
});

test('one signal is unknown, never removed', () => {
  const cases = [
    { listingPage: { result: 'gone' }, second: null }, // no second check at all
    { listingPage: { result: 'gone' }, second: { kind: 'search_absence', result: 'unknown' } }, // second could not be read
    { listingPage: { result: 'unknown' }, second: { kind: 'search_absence', result: 'gone' } }, // listing page could not be read
    { listingPage: { result: 'gone' }, second: { kind: 'profile_http_gone', result: profileUrlSignal(429) } }, // rate limited is not gone
    { listingPage: { result: 'gone' }, second: { kind: 'screenshot_looks_empty', result: 'gone' } }, // not an allowed second signal
    { listingPage: { result: 'gone' } }, // second missing
    {},
  ];
  for (const c of cases) assert.equal(decideRemoval(c).state, 'unknown', JSON.stringify(c));
});

test('the same fetch counted twice is one signal, so unknown', () => {
  const d = decideRemoval({ listingPage: { result: 'gone', url: LISTING }, second: { kind: 'profile_http_gone', result: 'gone', url: LISTING + '/' } });
  assert.equal(d.state, 'unknown');
  assert.equal(d.rule, 'second_not_independent');
});

test('conflict -> still_listed, and so is a listing that is present', () => {
  assert.equal(decideRemoval({ listingPage: { result: 'gone' }, second: { kind: 'search_absence', result: 'present' } }).state, 'still_listed');
  assert.equal(decideRemoval({ listingPage: { result: 'present' }, second: { kind: 'profile_http_gone', result: 'gone', url: LISTING } }).state, 'still_listed');
  assert.equal(decideRemoval({ listingPage: { result: 'gone' }, second: { kind: 'search_absence', result: 'present' } }).rule, 'conflict');
  assert.equal(decideRemoval({ listingPage: { result: 'present' }, second: { kind: 'search_absence', result: 'present' } }).state, 'still_listed');
  assert.equal(decideRemoval({ listingPage: { result: 'present' }, second: null }).state, 'still_listed');
});

test('profileUrlSignal: only 404 and 410 are gone', () => {
  assert.equal(profileUrlSignal(404), 'gone');
  assert.equal(profileUrlSignal(410), 'gone');
  assert.equal(profileUrlSignal(200), 'present');
  for (const s of [301, 302, 403, 429, 500, 503, null, undefined, 'abc']) assert.equal(profileUrlSignal(s), 'unknown', String(s));
});

test('signalsConfirmRemoval agrees with decideRemoval', () => {
  assert.equal(signalsConfirmRemoval({ listing_page: 'gone', second: { kind: 'search_absence', result: 'gone' } }), true);
  assert.equal(signalsConfirmRemoval({ listing_page: 'gone', second: { kind: null, result: 'unknown' } }), false);
  assert.equal(signalsConfirmRemoval(null), false);
});

// ---------- schedule ----------

test('schedule: T+14, then T+30 from submission, then monthly', () => {
  const t = '2026-01-01T00:00:00.000Z';
  assert.equal(nextCheckAt(t, 0), '2026-01-15T00:00:00.000Z');
  assert.equal(nextCheckAt(t, 1), '2026-01-31T00:00:00.000Z');
  assert.equal(nextCheckAt(t, 2), '2026-02-28T00:00:00.000Z'); // 31 Jan + 1 month, clamped
  assert.equal(nextCheckAt(t, 3), '2026-03-31T00:00:00.000Z');
  assert.equal(nextCheckAt(t, 4), '2026-04-30T00:00:00.000Z');
  assert.deepEqual(recheckDates(t, 2), ['2026-01-15T00:00:00.000Z', '2026-01-31T00:00:00.000Z']);
  assert.equal(addMonthsUTC('2026-12-15T10:00:00Z', 2).toISOString(), '2027-02-15T10:00:00.000Z');
  assert.throws(() => nextCheckAt(t, -1));
  assert.throws(() => nextCheckAt('not a date', 0));
});

// ---------- evidence ----------

const PNG = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
const sha = (b) => createHash('sha256').update(b).digest('hex');

test('evidence: R2 present -> object written under a deterministic key, row has sha256 and http_status', async () => {
  const puts = [];
  const bucket = { put: async (k, b, o) => puts.push({ k, b, o }) };
  const row = await storeEvidence({ bucket, caseId: 'c1', checkIndex: 1, phase: 'after', artifact: 'screenshot', bytes: PNG, httpStatus: 200, capturedAt: '2026-01-15T00:00:00.000Z' });
  assert.equal(row.sha256, sha(PNG));
  assert.equal(row.http_status, 200);
  assert.equal(row.r2_key, evidenceKey({ caseId: 'c1', checkIndex: 1, phase: 'after', artifact: 'screenshot' }));
  assert.equal(row.missing_reason, null);
  assert.equal(puts.length, 1);
});

test('evidence: R2 not provisioned -> row still written, r2_key null, reason code, hash kept', async () => {
  const row = await storeEvidence({ bucket: undefined, caseId: 'c1', checkIndex: 1, phase: 'after', artifact: 'html', bytes: '<html>gone</html>', httpStatus: 404, capturedAt: '2026-01-15T00:00:00.000Z' });
  assert.equal(row.r2_key, null);
  assert.equal(row.missing_reason, EVIDENCE_REASON.R2_NOT_PROVISIONED);
  assert.equal(row.sha256, sha('<html>gone</html>'));
  assert.equal(row.http_status, 404);
});

test('evidence: a failed R2 write or a failed capture is recorded, not dropped, and the error text is not stored', async () => {
  const bad = { put: async () => { throw new Error('secret-token-in-error'); } };
  const a = await storeEvidence({ bucket: bad, caseId: 'c1', checkIndex: 2, phase: 'after', artifact: 'html', bytes: 'x', httpStatus: 200, capturedAt: 't' });
  assert.equal(a.missing_reason, EVIDENCE_REASON.R2_WRITE_FAILED);
  assert.equal(a.r2_key, null);
  assert.ok(!JSON.stringify(a).includes('secret-token'));
  const b = await storeEvidence({ bucket: bad, caseId: 'c1', checkIndex: 2, phase: 'after', artifact: 'screenshot', bytes: null, httpStatus: null, capturedAt: 't' });
  assert.equal(b.missing_reason, EVIDENCE_REASON.CAPTURE_FAILED);
  assert.equal(b.sha256, null);
});

// ---------- re-check run (in-memory ports) ----------

function world(cases, verifyResult, { failUpdateOnce = false } = {}) {
  const state = { cases: structuredClone(cases), events: new Map(), evidence: new Map(), verifyCalls: 0, failUpdateOnce };
  const ports = {
    listDue: async (nowIso, limit) => state.cases.filter((c) => ['submitted', 'unknown', 'still_listed'].includes(c.state) && c.next_check_at && c.next_check_at <= nowIso).slice(0, limit),
    findEvent: async (k) => state.events.get(k) ?? null,
    verify: async (c) => { state.verifyCalls++; return typeof verifyResult === 'function' ? verifyResult(c) : verifyResult; },
    storeEvidence: async (row) => { state.evidence.set(`${row.case_id}|${row.check_index}|${row.phase}|${row.artifact}`, row); },
    evidenceBucket: null,
    recordEvent: async (ev) => {
      if (state.events.has(ev.event_key)) return { inserted: false, event: state.events.get(ev.event_key) };
      state.events.set(ev.event_key, ev);
      return { inserted: true, event: ev };
    },
    updateCase: async (id, patch) => {
      if (state.failUpdateOnce && 'state' in patch) { state.failUpdateOnce = false; throw new Error('db down'); }
      Object.assign(state.cases.find((c) => c.case_id === id), patch);
    },
  };
  return { state, ports };
}

const caseRow = (id, extra = {}) => ({ case_id: id, state: 'submitted', listing_url: LISTING, recipe_id: 'spokeo', recipe_version: '1.0.0', submitted_at: '2026-01-01T00:00:00.000Z', checks_done: 0, next_check_at: '2026-01-15T00:00:00.000Z', ...extra });
const GONE_BOTH = { listingPage: { result: 'gone', url: 'https://x.test/s' }, second: { kind: 'search_absence', result: 'gone' }, artifacts: [{ phase: 'after', artifact: 'screenshot', bytes: PNG, httpStatus: 200 }, { phase: 'after', artifact: 'html', bytes: '<html/>', httpStatus: 200 }] };
const NOW = new Date('2026-01-15T06:00:00.000Z');

test('re-running the run twice in one window creates one event per case', async () => {
  const w = world([caseRow('a'), caseRow('b'), caseRow('c', { next_check_at: '2026-02-01T00:00:00.000Z' }), caseRow('d', { state: 'queued' })], GONE_BOTH);
  const first = await runDueRechecks({ now: NOW, ports: w.ports });
  const second = await runDueRechecks({ now: NOW, ports: w.ports });
  assert.equal(first.checked, 2);
  assert.equal(second.examined, 0);
  assert.equal(w.state.events.size, 2);
  assert.deepEqual([...w.state.events.keys()].sort(), [checkEventKey('a', 1), checkEventKey('b', 1)]);
  assert.equal(w.state.verifyCalls, 2);
  assert.equal(w.state.evidence.size, 4); // two artifacts per case, r2_key null while the bucket is absent
  assert.ok([...w.state.evidence.values()].every((r) => r.r2_key === null && r.missing_reason === EVIDENCE_REASON.R2_NOT_PROVISIONED && r.sha256));
});

test('a crash after the event but before the case update does not write a second event or verify again', async () => {
  const w = world([caseRow('a')], GONE_BOTH, { failUpdateOnce: true });
  const first = await runDueRechecks({ now: NOW, ports: w.ports });
  assert.equal(first.errors, 1);
  assert.equal(w.state.events.size, 1);
  assert.equal(w.state.cases[0].state, 'submitted'); // still due
  const second = await runDueRechecks({ now: NOW, ports: w.ports });
  assert.equal(second.resumed, 1);
  assert.equal(w.state.events.size, 1);
  assert.equal(w.state.verifyCalls, 1);
  assert.equal(w.state.cases[0].state, 'removed');
});

test('outcomes: removed ends the schedule; unknown and still_listed are checked again on the next slot', async () => {
  const removed = world([caseRow('a')], GONE_BOTH);
  await runDueRechecks({ now: NOW, ports: removed.ports });
  assert.equal(removed.state.cases[0].state, 'removed');
  assert.equal(removed.state.cases[0].next_check_at, null);

  const one = world([caseRow('a')], { listingPage: { result: 'gone' }, second: null, artifacts: [] });
  await runDueRechecks({ now: NOW, ports: one.ports });
  assert.equal(one.state.cases[0].state, 'unknown');
  assert.equal(one.state.cases[0].next_check_at, '2026-01-31T00:00:00.000Z'); // T+30
  assert.equal(one.state.cases[0].checks_done, 1);
  // ...and it is picked up again at T+30
  const again = await runDueRechecks({ now: new Date('2026-01-31T01:00:00.000Z'), ports: one.ports });
  assert.equal(again.checked, 1);
  assert.equal(one.state.cases[0].checks_done, 2);
  assert.equal(one.state.cases[0].next_check_at, '2026-02-28T00:00:00.000Z'); // monthly from here
  assert.ok(RECHECKABLE_STATES.includes('submitted'));

  const conflict = world([caseRow('a')], { listingPage: { result: 'gone' }, second: { kind: 'search_absence', result: 'present' }, artifacts: [] });
  await runDueRechecks({ now: NOW, ports: conflict.ports });
  assert.equal(conflict.state.cases[0].state, 'still_listed');
});

test('a verify() failure records no event, leaves the case due, and stores no error text', async () => {
  const w = world([caseRow('a')], () => { throw new TypeError('https://broker.test/?token=abc'); });
  const r = await runDueRechecks({ now: NOW, ports: w.ports });
  assert.equal(r.errors, 1);
  assert.equal(w.state.events.size, 0);
  assert.equal(w.state.cases[0].state, 'submitted');
  assert.equal(w.state.cases[0].last_error, 'TypeError');
});

// ---------- receipt ----------

const seed = Buffer.from(randomBytes(32)).toString('base64');
const key = await importSigningKey(seed);
const trusted = [Buffer.from(key.publicKeyRaw).toString('base64url')];

const ev = (check_index, phase, artifact, bytes, extra = {}) => ({ case_id: 'case-1', check_index, phase, artifact, captured_at: `2026-01-0${check_index + 1}T00:00:00.000Z`, sha256: sha(bytes), http_status: 200, r2_key: `removal/case-1/${check_index}-${phase}-${artifact}`, missing_reason: null, ...extra });
const BEFORE = [ev(0, 'before', 'screenshot', 'b-shot'), ev(0, 'before', 'html', 'b-html')];
const baseCase = (state, extra = {}) => ({ case_id: 'case-1', broker_name: 'Example Broker', listing_url: LISTING, recipe_id: 'spokeo', recipe_version: '1.0.0', state, submitted_at: '2026-01-01T00:00:00.000Z', checks_done: 0, ...extra });
const GONE_SIGNALS = { listing_page: 'gone', second: { kind: 'search_absence', result: 'gone' } };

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

test('receipt for a case that ends unknown or still_listed is unconfirmed and says why, without the word removed', async () => {
  const unknownChecks = [{ check_index: 1, checked_at: '2026-01-15T06:00:00.000Z', outcome: 'unknown', signals: { listing_page: 'gone', second: { kind: null, result: 'unknown' } } }];
  const unknownEv = [...BEFORE, ev(1, 'after', 'screenshot', 'a-shot', { r2_key: null, missing_reason: 'r2_not_provisioned' })];
  const r = buildReceipt({ caseRow: baseCase('unknown', { checks_done: 1 }), checks: unknownChecks, evidence: unknownEv });
  assert.equal(r.status, 'unconfirmed');
  assert.equal(r.state, 'unknown');
  assert.deepEqual(r.recheck_dates.scheduled, ['2026-01-31T00:00:00.000Z']);
  const signed = await signReceipt(r, key);
  const html = renderReceiptHtml(signed, await verifyReceipt(signed, trusted));
  assert.match(html, /could not get two independent signals/);
  assert.match(html, /not stored \(r2_not_provisioned\)/);
  assert.doesNotMatch(html, /removed/i);

  const sl = buildReceipt({ caseRow: baseCase('still_listed', { checks_done: 1 }), checks: [{ ...unknownChecks[0], outcome: 'still_listed', signals: { listing_page: 'present', second: { kind: 'search_absence', result: 'gone' } } }], evidence: BEFORE });
  assert.equal(sl.status, 'unconfirmed');
  assert.doesNotMatch(JSON.stringify(sl), /removed/i);
});

test('only two agreeing signals print removed; a stored removed state with one signal is downgraded', () => {
  const afterEv = [...BEFORE, ev(1, 'after', 'screenshot', 'a-shot'), ev(1, 'after', 'html', 'a-html')];
  const good = buildReceipt({ caseRow: baseCase('removed', { checks_done: 1 }), checks: [{ check_index: 1, checked_at: '2026-01-15T06:00:00.000Z', outcome: 'removed', signals: GONE_SIGNALS }], evidence: afterEv });
  assert.equal(good.status, 'removed');
  assert.deepEqual(good.recheck_dates.scheduled, []);
  const bad = { check_index: 1, checked_at: '2026-01-15T06:00:00.000Z', outcome: 'removed', signals: { listing_page: 'gone', second: { kind: null, result: 'unknown' } } };
  assert.equal(receiptStatus(baseCase('removed'), [bad]), 'unconfirmed');
  assert.equal(receiptStatus(baseCase('removed'), []), 'unconfirmed');
});

test('a receipt signature verifies with the existing scheme, and fails if one evidence hash is altered', async () => {
  const afterEv = [...BEFORE, ev(1, 'after', 'screenshot', 'a-shot'), ev(1, 'after', 'html', 'a-html')];
  const receipt = buildReceipt({ caseRow: baseCase('removed', { checks_done: 1 }), checks: [{ check_index: 1, checked_at: '2026-01-15T06:00:00.000Z', outcome: 'removed', signals: GONE_SIGNALS }], evidence: afterEv });
  const signed = await signReceipt(receipt, key, { now: new Date('2026-01-15T07:00:00.000Z') });
  assert.equal(signed.signature.alg, 'Ed25519');
  assert.equal(signed.signature.issuer, 'MyPrivacyTOOL');

  const ok = await verifyReceipt(signed, trusted);
  assert.equal(ok.signature_valid, true);
  assert.equal(ok.issuer_key_trusted, true);
  // the same file survives a JSON round trip
  assert.equal((await verifyReceipt(JSON.parse(JSON.stringify(signed)), trusted)).signature_valid, true);

  const tampered = structuredClone(signed);
  tampered.report.evidence[1].sha256 = sha('something else');
  assert.equal((await verifyReceipt(tampered, trusted)).signature_valid, false);

  const flipped = structuredClone(signed);
  flipped.report.status = 'unconfirmed';
  assert.equal((await verifyReceipt(flipped, trusted)).signature_valid, false);

  const otherKey = await importSigningKey(Buffer.from(randomBytes(32)).toString('base64'));
  const foreign = await signReceipt(receipt, otherKey);
  const f = await verifyReceipt(foreign, trusted);
  assert.equal(f.signature_valid, true);
  assert.equal(f.issuer_key_trusted, false); // valid maths, not our key
});

test('the page handler: GET only, 404 when there is no receipt, flags a tampered receipt, never indexed', async () => {
  const receipt = buildReceipt({ caseRow: baseCase('submitted'), checks: [], evidence: BEFORE });
  const signed = await signReceipt(receipt, key);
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
  const receipt = buildReceipt({ caseRow: baseCase('submitted', { listing_url: 'https://x.test/<script>alert(1)</script>' }), checks: [], evidence: [] });
  const signed = await signReceipt(receipt, key);
  const html = renderReceiptHtml(signed, await verifyReceipt(signed, trusted));
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /&lt;script&gt;/);
});
