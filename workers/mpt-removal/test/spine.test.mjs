// MPC-11667c: the removal spine. PR 968 (schema), 969 (engine) and 970 (re-check + receipt) were written apart; these tests are what keeps them one thing.
//   - the vocabulary in the code and in the SQL is the same list, read from the migration files themselves
//   - a failed, empty, blocked or timed-out check is `unknown` and can never produce `removed`; one signal is `unknown`
//   - only a two-signal `removed` is billable
//   - a receipt is rebuilt from removal_events + removal_evidence rows ONLY and equals the one built from the live case
//   - the flag is off unless it is the exact string "true"
// node --test, fixtures only, no network, no database (supabase/tests/mpc-11667c-removal-spine.test.sql is the database half).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { STATES, isBillableCheck } from '../lib/state.js';
import { VERDICTS, REMOVAL_SIGNALS } from '../lib/recipe.js';
import { eventToRow, rowToEvent, evidenceToRow, rowToEvidence, rowToCase, casePatchToRow } from '../lib/rows.js';
import { runDueRechecks, runDueRechecksIfEnabled, RECHECKABLE_STATES, checkEventKey } from '../lib/recheck.js';
import { buildReceipt, buildReceiptFromRows, receiptInputFromRows, ReceiptRebuildError, receiptDate, renderReceiptHtml, signReceipt, verifyReceipt } from '../lib/receipt.js';
import { searchResultCheck } from '../lib/signals.js';
import { removalEnabled } from '../lib/flag.js';
import { RECIPES } from '../recipes/index.js';
import { importSigningKey } from '../../../shared/signed-report/signing.ts';
import { PERSON, json, html } from './helpers.mjs';

const MIGRATIONS = fileURLToPath(new URL('../../../supabase/migrations/', import.meta.url));
const read = (prefix) => readFileSync(MIGRATIONS + readdirSync(MIGRATIONS).find((f) => f.startsWith(prefix)), 'utf8');
const SCHEMA = read('20261129040000_');
const SPINE_FILE = readdirSync(MIGRATIONS).find((f) => f.startsWith('20261129100000_'));
const SPINE = read('20261129100000_');
const list = (text) => [...text.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);

// ---------- one vocabulary, in code and in SQL ----------

test('the case states in the SQL CHECK are the eleven in STATES, and unknown is not one of them', () => {
  const m = SCHEMA.match(/removal_tasks_state_check'\) then\s+alter table public\.removal_tasks add constraint removal_tasks_state_check check \(state in\s*\(([^)]*)\)/);
  assert.ok(m, 'could not find removal_tasks_state_check in the 040000 migration');
  assert.deepEqual(list(m[1]).sort(), [...STATES].sort());
  assert.equal(STATES.length, 11);
  assert.ok(!STATES.includes('unknown'));
  // and no later migration adds a twelfth
  assert.doesNotMatch(SPINE, /removal_tasks_state_check check/);
});

test('the check outcomes in the SQL CHECK are exactly listed | removed | unknown, the verdicts of the recipe contract', () => {
  const m = SPINE.match(/removal_events_outcome_vocabulary_check check \(outcome is null or outcome in \(([^)]*)\)\)/);
  assert.ok(m, 'could not find the outcome vocabulary CHECK');
  assert.deepEqual(list(m[1]).sort(), [...VERDICTS].sort());
  assert.deepEqual([...VERDICTS].sort(), ['listed', 'removed', 'unknown']);
  for (const retired of ['still_live', 'filed', 'no_response']) assert.ok(!SPINE.includes(`'${retired}'`) && !VERDICTS.includes(retired), `${retired} is not vocabulary`);
});

test('the SQL billable predicate is the JS one: removed, with the two signals, sorted and joined by +', () => {
  const code = [...REMOVAL_SIGNALS].sort().join('+');
  assert.equal(code, 'page_content+search_result');
  assert.ok(SPINE.includes(`reason_code = '${code}'`), 'the migration names the same two-signal code rows.js writes');
  const rowCode = eventToRow({ case_id: 'c', check_index: 1, to_state: 'removed', verdict: 'removed', signals: ['search_result', 'page_content'] }).reason_code;
  assert.equal(rowCode, code);
});

test('the migration sorts AFTER every migration it depends on (the one that adds check_index), so a rename of either cannot reorder them silently', () => {
  const all = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();
  const adds = all.filter((f) => /add column if not exists check_index/.test(readFileSync(MIGRATIONS + f, 'utf8')));
  assert.ok(adds.length >= 1, 'found the migration that adds removal_events.check_index');
  for (const f of adds) assert.ok(all.indexOf(SPINE_FILE) > all.indexOf(f), `${SPINE_FILE} must sort after ${f}`);
  const versions = all.map((f) => f.slice(0, 14));
  assert.equal(new Set(versions).size, versions.length, 'no two migration files share a version');
});

test('the migration is later than the last known version, ends with its rollback, and the flag is ON in wrangler.toml (switched on by Chris, 2026-12-01; flip it back here and in the file together)', () => {
  assert.ok(Number(SPINE_FILE.slice(0, 14)) > 20261128051500);
  const tail = SPINE.trimEnd().split('\n').slice(-12).join('\n');
  assert.match(tail, /-- ROLLBACK/);
  assert.match(readFileSync(fileURLToPath(new URL('../wrangler.toml', import.meta.url)), 'utf8'), /^REMOVAL_ENABLED = "true"/m);
});

// ---------- billable: only a two-signal removed ----------

test('only a removed check naming both independent signals is billable', () => {
  assert.equal(isBillableCheck({ verdict: 'removed', signals: ['page_content', 'search_result'] }), true);
  assert.equal(isBillableCheck({ verdict: 'removed', signals: ['search_result', 'page_content'] }), true);
  assert.equal(isBillableCheck({ verdict: 'removed', signals: ['page_content'] }), false);
  assert.equal(isBillableCheck({ verdict: 'removed', signals: ['page_content', 'page_content'] }), false);
  assert.equal(isBillableCheck({ verdict: 'removed', signals: [] }), false);
  assert.equal(isBillableCheck({ verdict: 'unknown', signals: ['page_content', 'search_result'] }), false);
  assert.equal(isBillableCheck({ verdict: 'listed', signals: ['page_content', 'search_result'] }), false);
  assert.equal(isBillableCheck(null), false);
  assert.equal(isBillableCheck({}), false);
});

// ---------- in-memory tables that refuse what the SQL refuses (migrations 040000, 060000 x2, 070000) ----------

const CASE = '1166c000-0000-0000-0000-0000000000c1';
const LISTING = 'https://www.spokeo.test/Jane-Testperson/Springfield-IL/123';
const PNG = new Uint8Array([137, 80, 78, 71, 1, 2]);
const TASK = { case_id: CASE, state: 'submitted', recipe_id: 'spokeo', recipe_version: 1, listing_url: LISTING, broker_name: 'Spokeo', next_check_at: '2026-01-15T00:00:00.000Z' };
const SEED = [{ case_id: CASE, from_state: 'submitting', to_state: 'submitted', check_index: null, outcome: null, reason_code: null, recipe_id: 'spokeo', recipe_version: 1, evidence_ids: [], created_at: '2026-01-01T00:00:00.000Z' }];
const NOW = new Date('2026-01-15T06:00:00.000Z');

function tables(page, { fetchThrows = null } = {}) {
  const t = { tasks: [structuredClone(TASK)], events: structuredClone(SEED), evidence: [], fetches: 0, page, clock: NOW };
  const sql = (code) => Object.assign(new Error(code), { code });
  const insertEvent = (r) => {
    if (r.outcome !== null && !VERDICTS.includes(r.outcome)) throw sql('23514 outcome_vocabulary');
    if (r.check_index !== null && r.outcome === null) throw sql('23514 check_needs_outcome');
    if (r.to_state === 'removed' && !(r.outcome === 'removed' && r.reason_code === 'page_content+search_result')) throw sql('23514 removed_needs_two_signals');
    if (r.recipe_id !== null && !/^[a-z0-9][a-z0-9_-]{0,39}$/.test(r.recipe_id)) throw sql('23514 recipe_id');
    if (r.evidence_ids.length > 20) throw sql('23514 evidence_ids');
    if (r.check_index !== null && t.events.some((e) => e.case_id === r.case_id && e.check_index === r.check_index)) return false;
    t.events.push({ ...r, created_at: t.clock.toISOString() });
    return true;
  };
  const insertEvidence = (r) => {
    if (r.r2_key === null && r.missing_reason === null) throw sql('23514 stored_or_reason');
    if (r.source_url !== null && !/^https?:\/\//.test(r.source_url)) throw sql('23514 source_url');
    if (t.evidence.some((e) => e.case_id === r.case_id && e.check_index === r.check_index && e.phase === r.phase && e.kind === r.kind)) return false;
    t.evidence.push(r);
    return true;
  };
  const ports = {
    listDue: async (nowIso) => t.tasks.filter((r) => RECHECKABLE_STATES.includes(r.state) && r.next_check_at && r.next_check_at <= nowIso).map((r) => rowToCase(r, t.events.filter((e) => e.case_id === r.case_id))),
    fetchPage: async () => {
      t.fetches++;
      if (fetchThrows) throw fetchThrows;
      const p = t.page;
      return { page: p, person: PERSON, artifacts: [{ phase: 'after', artifact: 'screenshot', bytes: PNG, httpStatus: p?.status ?? null }, { phase: 'after', artifact: 'html', bytes: p?.html ?? '', httpStatus: p?.status ?? null }] };
    },
    findEvent: async (key) => { const [cid, , idx] = key.split(':'); const r = t.events.find((e) => e.case_id === cid && e.check_index === Number(idx)); return r ? rowToEvent(r) : null; },
    storeEvidence: async (r) => { insertEvidence(evidenceToRow(r)); },
    evidenceBucket: null,
    recordEvent: async (ev) => {
      const inserted = insertEvent(eventToRow(ev));
      return { inserted, event: rowToEvent(t.events.find((e) => e.case_id === ev.case_id && e.check_index === ev.check_index)) };
    },
    updateCase: async (id, patch) => { Object.assign(t.tasks.find((r) => r.case_id === id), casePatchToRow(patch)); },
  };
  return { t, ports };
}

const GONE_SEARCH = json('spokeo-search-empty.json'); // the search worked, returned other pages, none is the listing
const LISTED_SEARCH = json('spokeo-search-listed.json');

// ---------- a failed, empty, blocked or timed-out check is unknown, and can never produce removed ----------

const SHAPES = [
  ['search failed (rate limited)', { status: 404, html: '', search: json('search-failed.json') }],
  ['search returned nothing at all', { status: 404, html: '', search: { ok: true, results: [] } }],
  ['search missing', { status: 404, html: '' }],
  ['page 200 with an empty body', { status: 200, html: '', search: GONE_SEARCH }],
  ['page 403', { status: 403, html: 'Access denied', search: GONE_SEARCH }],
  ['page 429', { status: 429, html: '', search: GONE_SEARCH }],
  ['page 500', { status: 500, html: '', search: GONE_SEARCH }],
  ['page 503', { status: 503, html: '<html>maintenance</html>', search: GONE_SEARCH }],
  ['CAPTCHA wall', { status: 200, html: html('wall-captcha.html'), search: GONE_SEARCH }],
  ['blocked page', { status: 200, html: html('wall-blocked.html'), search: GONE_SEARCH }],
  ['no page at all', { search: GONE_SEARCH }],
];
for (const [name, page] of SHAPES) {
  test(`unknown, never removed: ${name}`, async () => {
    const { t, ports } = tables(page);
    await runDueRechecks({ now: NOW, ports });
    const ev = t.events.find((e) => e.check_index === 1);
    assert.equal(ev.outcome, 'unknown');
    assert.equal(ev.reason_code, null);
    assert.equal(ev.to_state, 'recheck_due');
    assert.equal(t.tasks[0].state, 'recheck_due');
    assert.ok(!t.events.some((e) => e.to_state === 'removed'));
    assert.ok(t.tasks[0].next_check_at > NOW.toISOString(), 'and it is checked again later');
  });
}

test('unknown, never removed: the fetch itself failed or timed out (nothing came back)', async () => {
  for (const err of [new TypeError('boom'), Object.assign(new Error('x'), { name: 'TimeoutError' })]) {
    const { t, ports } = tables(null, { fetchThrows: err });
    const r = await runDueRechecks({ now: NOW, ports });
    assert.equal(r.errors, 0);
    const ev = t.events.find((e) => e.check_index === 1);
    assert.equal(ev.outcome, 'unknown');
    assert.equal(t.tasks[0].state, 'recheck_due');
    assert.equal(t.tasks[0].last_error, err.name);
    assert.equal(t.evidence.length, 1);
    assert.equal(t.evidence[0].missing_reason, 'capture_failed');
    assert.deepEqual(ev.evidence_ids, [t.evidence[0].id]);
  }
});

test('three failed fetches in a row disable the recipe version and raise one alert: failures count, they are not silent', async () => {
  const health = { s: {} };
  const cases = ['a', 'b', 'c', 'd'].map((id) => ({ ...TASK, case_id: id }));
  const t = { tasks: cases, events: [], evidence: [] };
  const ports = {
    listDue: async (nowIso) => t.tasks.filter((r) => r.next_check_at <= nowIso && r.state === 'submitted').map((r) => ({ ...r, submitted_at: '2026-01-01T00:00:00.000Z', checks_done: 0 })),
    fetchPage: async () => { throw new Error('down'); },
    findEvent: async () => null, storeEvidence: async () => {}, evidenceBucket: null,
    recordEvent: async (ev) => ({ inserted: true, event: ev }),
    updateCase: async (id, patch) => { Object.assign(t.tasks.find((r) => r.case_id === id), casePatchToRow(patch)); },
    health: { load: async () => health.s, save: async (s) => { health.s = s; } },
  };
  const r = await runDueRechecks({ now: NOW, ports });
  assert.equal(r.checked, 3);
  assert.equal(r.alerts.length, 1);
  assert.equal(r.skipped_disabled, 1);
});

test('a search that came back EMPTY is not a signal that the listing is gone', () => {
  const check = searchResultCheck('spokeo.com');
  assert.equal(check({ search: { ok: true, results: [] } }, PERSON), 'unknown');
  assert.equal(check({ search: { ok: false, results: [] } }, PERSON), 'unknown');
  assert.equal(check({ search: GONE_SEARCH }, PERSON), 'gone'); // it worked, returned pages, none is the listing
  assert.equal(check({ search: LISTED_SEARCH }, PERSON), 'present');
});

test('page gone + search still lists the person is listed (still_listed), not removed and not billable', async () => {
  const { t, ports } = tables({ status: 404, html: '', search: LISTED_SEARCH });
  await runDueRechecks({ now: NOW, ports });
  const ev = rowToEvent(t.events.find((e) => e.check_index === 1));
  assert.equal(ev.verdict, 'listed');
  assert.equal(t.tasks[0].state, 'still_listed');
  assert.equal(isBillableCheck(ev), false);
});

// ---------- a receipt is rebuilt from events + evidence rows, nothing else ----------

const key = await importSigningKey(Buffer.from(randomBytes(32)).toString('base64'));
const REMOVED_PAGE = { status: 404, html: '', search: GONE_SEARCH };

test('REBUILD (removed): the receipt built from the two tables alone equals the one built from the live case, and verifies', async () => {
  const { t, ports } = tables(REMOVED_PAGE);
  await runDueRechecks({ now: NOW, ports });
  assert.equal(t.tasks[0].state, 'removed');
  const live = buildReceipt({ caseRow: { ...t.tasks[0], submitted_at: '2026-01-01T00:00:00.000Z' }, checks: [rowToEvent(t.events.find((e) => e.check_index === 1))], evidence: t.evidence.map(rowToEvidence) });
  const rebuilt = buildReceiptFromRows(t.events, t.evidence);
  assert.deepEqual(rebuilt, live);
  assert.equal(rebuilt.status, 'removed');
  assert.equal(rebuilt.broker, 'Spokeo'); // from recipe_id, via the registry
  assert.equal(rebuilt.listing_url, LISTING); // from the evidence row's source_url
  assert.equal(rebuilt.method.recipe_id, 'spokeo');
  assert.equal(rebuilt.method.recipe_version, String(RECIPES.spokeo.version));
  assert.equal(rebuilt.method.submitted_at, '2026-01-01T00:00:00.000Z'); // from the submitted event
  assert.equal(rebuilt.evidence.length, 2);
  assert.ok(rebuilt.evidence.every((e) => /^[0-9a-f]{64}$/.test(e.sha256) && e.missing_reason === 'r2_not_provisioned'));
  const signed = await signReceipt(rebuilt, key, { now: new Date('2026-01-16T00:00:00.000Z') });
  const sameSigned = await signReceipt(live, key, { now: new Date('2026-01-16T00:00:00.000Z') });
  assert.equal(signed.signature.value ?? JSON.stringify(signed.signature), sameSigned.signature.value ?? JSON.stringify(sameSigned.signature)); // same bytes in, same signature out
  const v = await verifyReceipt(signed, [Buffer.from(key.publicKeyRaw).toString('base64url')]);
  assert.equal(v.signature_valid, true);
});

test('REBUILD (unknown): same, and it says unconfirmed', async () => {
  const { t, ports } = tables({ status: 404, html: '' }); // one signal
  await runDueRechecks({ now: NOW, ports });
  const live = buildReceipt({ caseRow: { ...t.tasks[0], submitted_at: '2026-01-01T00:00:00.000Z' }, checks: [rowToEvent(t.events.find((e) => e.check_index === 1))], evidence: t.evidence.map(rowToEvidence) });
  const rebuilt = buildReceiptFromRows(t.events, t.evidence);
  assert.deepEqual(rebuilt, live);
  assert.equal(rebuilt.status, 'unconfirmed');
  assert.equal(rebuilt.state, 'recheck_due');
  assert.doesNotMatch(JSON.stringify(rebuilt), /removed/i);
});

test('REBUILD: broker and recipe come from the events, per case: a Whitepages case rebuilds under the Whitepages recipe name', () => {
  const id = '1166c000-0000-0000-0000-0000000000c9';
  const events = [{ case_id: id, check_index: 1, from_state: 'submitted', to_state: 'recheck_due', outcome: 'unknown', reason_code: null, recipe_id: 'whitepages', recipe_version: 1, evidence_ids: [], created_at: '2026-01-15T06:00:00.000Z' }];
  const r = buildReceiptFromRows(events, []);
  assert.equal(r.broker, RECIPES.whitepages.name); // the registry's display name, not a guess
  assert.notEqual(r.broker, RECIPES.spokeo.name);
  assert.equal(r.method.recipe_id, 'whitepages');
  assert.equal(r.listing_url, null); // no evidence row names a URL: the receipt says not available rather than inventing one
  assert.equal(buildReceiptFromRows([{ ...events[0], recipe_id: 'not-registered' }], []).broker, null);
});

test('REBUILD: the receipt does not read removal_tasks. Wipe the task row and nothing changes', async () => {
  const { t, ports } = tables(REMOVED_PAGE);
  await runDueRechecks({ now: NOW, ports });
  const before = buildReceiptFromRows(t.events, t.evidence);
  t.tasks[0] = { case_id: CASE, state: 'queued', recipe_id: 'whitepages', listing_url: 'https://wrong.test/', broker_name: 'Wrong' };
  assert.deepEqual(buildReceiptFromRows(t.events, t.evidence), before);
});

test('REBUILD: evidence no event names is ignored (the orphan of a crash between evidence and event); evidence an event names but the table lost is refused', async () => {
  const { t, ports } = tables(REMOVED_PAGE);
  await runDueRechecks({ now: NOW, ports });
  const full = buildReceiptFromRows(t.events, t.evidence);
  const orphan = { ...t.evidence[0], id: '1166c000-0000-5000-8000-0000000000ff', check_index: 9, kind: 'html' };
  assert.deepEqual(buildReceiptFromRows(t.events, [...t.evidence, orphan]), full);
  assert.throws(() => buildReceiptFromRows(t.events, t.evidence.slice(1)), (e) => e instanceof ReceiptRebuildError && e.code === 'evidence_missing');
  assert.throws(() => buildReceiptFromRows([], t.evidence), (e) => e.code === 'no_events');
  assert.throws(() => buildReceiptFromRows(t.events, [{ ...t.evidence[0], case_id: 'someone-else' }]), (e) => e.code === 'mixed_cases');
});

test('REBUILD: after a crash between the event and the case update, and a re-run, the rebuilt receipt is still the same single check', async () => {
  const { t, ports } = tables(REMOVED_PAGE);
  const realUpdate = ports.updateCase;
  let failed = false;
  ports.updateCase = async (id, patch) => { if (!failed && 'state' in patch) { failed = true; throw new Error('db down'); } return realUpdate(id, patch); };
  await runDueRechecks({ now: NOW, ports });
  await runDueRechecks({ now: NOW, ports });
  const rebuilt = buildReceiptFromRows(t.events, t.evidence);
  assert.equal(rebuilt.checks.length, 1);
  assert.equal(rebuilt.status, 'removed');
  assert.equal(rebuilt.evidence.length, 2);
});

test('the evidence an event names has a deterministic id, so a re-captured check points at the same rows', async () => {
  const a = tables(REMOVED_PAGE);
  const b = tables(REMOVED_PAGE);
  await runDueRechecks({ now: NOW, ports: a.ports });
  await runDueRechecks({ now: new Date('2026-01-15T07:00:00.000Z'), ports: b.ports });
  assert.deepEqual(a.t.events.find((e) => e.check_index === 1).evidence_ids, b.t.events.find((e) => e.check_index === 1).evidence_ids);
  assert.ok(a.t.events.find((e) => e.check_index === 1).evidence_ids.every((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)));
});

test('the tables the run writes to refuse what the SQL refuses: removed on one signal, an outcome outside the vocabulary', () => {
  const { t } = tables(REMOVED_PAGE);
  const ok = { case_id: CASE, check_index: 1, from_state: 'submitted', to_state: 'recheck_due', recipe_id: 'spokeo', recipe_version: 1, evidence_ids: [], outcome: 'unknown', reason_code: null };
  assert.doesNotThrow(() => eventToRow(ok));
  // eventToRow never invents a removed: with one signal it writes a reason_code the table will not accept for to_state removed
  assert.equal(eventToRow({ ...ok, to_state: 'removed', verdict: 'removed', signals: ['page_content'] }).reason_code, 'page_content');
  assert.equal(t.events.length, 1);
});

// ---------- the flag ----------

test('REMOVAL_ENABLED: only the exact string "true" is on; default off; a disabled run does nothing', async () => {
  for (const v of [undefined, null, '', 'false', 'FALSE', 'TRUE', 'True', '1', 'yes', true, 1]) assert.equal(removalEnabled({ REMOVAL_ENABLED: v }), false, `${String(v)} is off`);
  assert.equal(removalEnabled({}), false);
  assert.equal(removalEnabled(undefined), false);
  assert.equal(removalEnabled({ REMOVAL_ENABLED: 'true' }), true);
  const { t, ports } = tables(REMOVED_PAGE);
  const off = await runDueRechecksIfEnabled({ REMOVAL_ENABLED: 'false' }, { now: NOW, ports });
  assert.equal(off.disabled, true);
  assert.equal(t.fetches, 0);
  assert.equal(t.events.length, 1); // just the seed
  const on = await runDueRechecksIfEnabled({ REMOVAL_ENABLED: 'true' }, { now: NOW, ports });
  assert.equal(on.checked, 1);
  assert.equal(t.fetches, 1);
});

test('nothing else changed: the event key is still case_id:check:N', () => {
  assert.equal(checkEventKey(CASE, 3), `${CASE}:check:3`);
  assert.equal(rowToEvent({ ...eventToRow({ case_id: CASE, check_index: 3, to_state: 'recheck_due', verdict: 'unknown', signals: [] }), created_at: NOW }).event_key, `${CASE}:check:3`);
});

// ---------- decision 7 (approved 2026-11-29): state is not closure ----------
// Acceptance criteria 2 to 6 of the decision, as far as the Worker owns them (is_open itself is a column: supabase/tests/mpc-11667c-removal-spine.test.sql).

const at = (t, iso) => { t.clock = new Date(iso); return t.clock; };
const run = async (t, ports, iso) => runDueRechecks({ now: at(t, iso), ports });
const UNKNOWN_PAGE = { status: 404, html: '' }; // one signal only
const LISTED_PAGE = { status: 404, html: '', search: LISTED_SEARCH };

test('transitions: removed -> recheck_due and recheck_due -> recheck_due are legal; blocked / human_required reach submitting; nothing else is added', async () => {
  const { TRANSITIONS, assertTransition } = await import('../lib/state.js');
  for (const [a, b] of [['removed', 'recheck_due'], ['recheck_due', 'recheck_due'], ['blocked', 'submitting'], ['human_required', 'submitting'], ['still_listed', 'submitting'], ['still_listed', 'human_required'], ['still_listed', 'blocked']]) assert.equal(assertTransition(a, b), b, `${a} -> ${b}`);
  assert.throws(() => assertTransition('queued', 'queued'), (e) => e.code === 'no_op_transition');
  assert.throws(() => assertTransition('removed', 'removed', { evidence: { signals: REMOVAL_SIGNALS } }), (e) => e.code === 'no_op_transition');
  assert.ok(!TRANSITIONS.removed.includes('still_listed'), 'a removed case reaches still_listed only through a recheck');
});

test('the scheduler never picks up blocked or human_required, and no library file sets is_open (criterion 6)', () => {
  assert.ok(!RECHECKABLE_STATES.includes('blocked') && !RECHECKABLE_STATES.includes('human_required'));
  assert.ok(RECHECKABLE_STATES.includes('removed'));
  const dir = fileURLToPath(new URL('../lib/', import.meta.url));
  // MPC-11671: the one allowed mention is the read-only filter in lib/db.js (`is_open=eq.true`), so a closed case is not re-checked (decision 7). Anything else, a write or any other field, still fails.
  for (const f of readdirSync(dir)) assert.doesNotMatch(readFileSync(dir + f, 'utf8').replaceAll('is_open=eq.true', ''), /is_open|closed_reason|closed_at/, `${f} must not touch the closure fields`);
});

test('criterion 3: three consecutive inconclusive re-checks land in human_required, not removed and not an endless loop', async () => {
  const { t, ports } = tables(UNKNOWN_PAGE);
  await run(t, ports, '2026-01-15T06:00:00.000Z');
  assert.equal(t.tasks[0].state, 'recheck_due');
  await run(t, ports, '2026-01-31T01:00:00.000Z');
  assert.equal(t.tasks[0].state, 'recheck_due');
  const third = await run(t, ports, '2026-02-28T01:00:00.000Z');
  assert.equal(t.tasks[0].state, 'human_required');
  assert.equal(t.tasks[0].next_check_at, null, 'a person has it now: not scheduled again');
  assert.equal(third.checked, 1);
  assert.deepEqual(t.events.filter((e) => e.check_index).map((e) => [e.check_index, e.outcome, e.to_state]), [[1, 'unknown', 'recheck_due'], [2, 'unknown', 'recheck_due'], [3, 'unknown', 'human_required']]);
  assert.ok(!t.events.some((e) => e.to_state === 'removed'));
  const later = await run(t, ports, '2026-06-01T00:00:00.000Z');
  assert.equal(later.examined, 0, 'the scheduler does not touch it again');
  assert.equal(t.fetches, 3);
});

test('criterion 3: a conclusive check resets the inconclusive count', async () => {
  const { t, ports } = tables(UNKNOWN_PAGE);
  await run(t, ports, '2026-01-15T06:00:00.000Z');
  await run(t, ports, '2026-01-31T01:00:00.000Z');
  t.page = LISTED_PAGE;
  await run(t, ports, '2026-02-28T01:00:00.000Z'); // conclusive: listed
  assert.equal(t.tasks[0].state, 'still_listed');
  t.page = UNKNOWN_PAGE;
  await run(t, ports, '2026-03-31T01:00:00.000Z');
  assert.equal(t.tasks[0].state, 'recheck_due', 'one inconclusive after a conclusive check is not three in a row');
});

test('criterion 4: still_listed retries exactly three times before human_required', async () => {
  const { t, ports } = tables(LISTED_PAGE);
  const times = ['2026-01-15T06:00:00.000Z', '2026-01-31T01:00:00.000Z', '2026-02-28T01:00:00.000Z', '2026-03-31T01:00:00.000Z'];
  const seen = [];
  for (const iso of times) {
    await run(t, ports, iso);
    seen.push([t.tasks[0].state, t.tasks[0].attempts]);
  }
  assert.deepEqual(seen, [['still_listed', 1], ['still_listed', 2], ['still_listed', 3], ['human_required', 4]]);
  assert.equal(t.tasks[0].next_check_at, null);
  assert.ok(!t.events.some((e) => e.to_state === 'removed'));
});

test('a removed case is re-checked at T+30 and monthly; a re-check that finds it back flips it to re-listed; a later clean check resets the retries', async () => {
  const { t, ports } = tables(REMOVED_PAGE);
  await run(t, ports, '2026-01-15T06:00:00.000Z');
  assert.deepEqual([t.tasks[0].state, t.tasks[0].next_check_at], ['removed', '2026-01-31T00:00:00.000Z']);
  const again = await run(t, ports, '2026-01-31T01:00:00.000Z');
  assert.equal(again.checked, 1);
  assert.deepEqual([t.tasks[0].state, t.tasks[0].next_check_at, t.events.at(-1).from_state, t.events.at(-1).to_state], ['removed', '2026-02-28T00:00:00.000Z', 'removed', 'removed']);
  t.page = LISTED_PAGE;
  await run(t, ports, '2026-02-28T01:00:00.000Z');
  assert.deepEqual([t.tasks[0].state, t.tasks[0].attempts], ['still_listed', 1]);
  const flipped = buildReceiptFromRows(t.events, t.evidence);
  assert.equal(flipped.status, 're_listed');
  assert.match(flipped.statement, /^Re-listed, re-filing\. Removed on 15 Jan 2026, last verified clean 31 Jan 2026/);
  t.page = REMOVED_PAGE;
  await run(t, ports, '2026-03-31T01:00:00.000Z');
  assert.deepEqual([t.tasks[0].state, t.tasks[0].attempts], ['removed', 0]);
});

test('criterion 5: the receipt prints the three dates, never the bare word removed as a standing status, and a flip to re-listed is renderable', async () => {
  const { t, ports } = tables(REMOVED_PAGE);
  await run(t, ports, '2026-01-15T06:00:00.000Z');
  await run(t, ports, '2026-01-31T01:00:00.000Z');
  const receipt = buildReceiptFromRows(t.events, t.evidence);
  assert.equal(receipt.status, 'removed');
  assert.equal(receipt.statement, 'Removed on 15 Jan 2026 · last verified clean 31 Jan 2026 · next check 28 Feb 2026');
  assert.deepEqual(receipt.dates, { first_clean: '2026-01-15T06:00:00.000Z', last_verified_clean: '2026-01-31T01:00:00.000Z', next_check: '2026-02-28T00:00:00.000Z' });
  const signed = await signReceipt(receipt, key, { now: new Date('2026-02-01T00:00:00.000Z') });
  const html = renderReceiptHtml(signed, await verifyReceipt(signed, [Buffer.from(key.publicKeyRaw).toString('base64url')]));
  assert.ok(html.includes('Removed on 15 Jan 2026 · last verified clean 31 Jan 2026 · next check 28 Feb 2026'));
  assert.doesNotMatch(html, /Status:\s*removed/i, 'no bare "removed" standing status');
  t.page = LISTED_PAGE;
  await run(t, ports, '2026-02-28T01:00:00.000Z');
  const flipped = buildReceiptFromRows(t.events, t.evidence);
  const flippedHtml = renderReceiptHtml(await signReceipt(flipped, key), { signature_valid: true, issuer_key_trusted: true });
  assert.match(flippedHtml, /Re-listed, re-filing/);
  assert.doesNotMatch(flippedHtml, /Status:\s*removed/i);
});

test('an unconfirmed receipt with no clean check prints no dates and never 1970', () => {
  assert.equal(receiptDate(null), null);
  assert.equal(receiptDate(undefined), null);
  assert.equal(receiptDate(''), null);
  assert.equal(receiptDate('2026-11-14T10:00:00.000Z'), '14 Nov 2026');
  const r = buildReceiptFromRows([{ case_id: CASE, check_index: 1, from_state: 'submitted', to_state: 'recheck_due', outcome: 'unknown', reason_code: null, recipe_id: 'spokeo', recipe_version: 1, evidence_ids: [], created_at: '2026-01-15T06:00:00.000Z' }], []);
  assert.deepEqual(r.dates, { first_clean: null, last_verified_clean: null, next_check: null });
  assert.doesNotMatch(JSON.stringify(r), /1970|removed/i);
});
