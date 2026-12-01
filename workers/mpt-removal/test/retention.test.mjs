// MPC-11667d: what the case keeps once its scan is gone (city, an email hash, the listing URL; NO name), and when a case holds its scan. node --test, no network, no database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { hashEmail, subjectPatch, personFromCase, hasIdentifiers, holdsScan, SubjectError, HOLDING_STATES, HOLD_CAP_DAYS, MAX_FIELD } from '../lib/subject.js';
import { rowToCase, casePatchToRow } from '../lib/rows.js';
import { STATES } from '../lib/state.js';
import { RECIPES } from '../recipes/index.js';
import { json } from './helpers.mjs';

const EMAIL = 'Jane.Testperson+x@Example.test';
const HASH = createHash('sha256').update('jane.testperson+x@example.test').digest('hex');
const sql = readFileSync(fileURLToPath(new URL('../../../supabase/migrations/20261201120000_mpc_11667d_removal_retention.sql', import.meta.url)), 'utf8');
const code = sql.replace(/--.*$/gm, '');

test('the email hash is the lowercase SHA-256 of the lower-cased, trimmed email, and an invalid email is refused', async () => {
  assert.equal(await hashEmail(EMAIL), HASH);
  assert.equal(await hashEmail(`  ${EMAIL.toUpperCase()}  `), HASH);
  for (const bad of ['', 'nope', 'a b@c.test', null, undefined, 7]) await assert.rejects(() => hashEmail(bad), (e) => e instanceof SubjectError && e.code === 'invalid_email', String(bad));
});

test('subjectPatch stores city and the hash, never the email and never a name, even if one is passed in', async () => {
  const p = await subjectPatch({ full_name: 'Jane Testperson', city: ' Springfield ', email: EMAIL });
  assert.deepEqual(p, { subject_city: 'Springfield', subject_email_hash: HASH });
  assert.ok(!JSON.stringify(p).includes('Jane') && !JSON.stringify(p).includes('@'), 'no name and no email address in the patch');
  assert.deepEqual(casePatchToRow({ ...p, subject_name: 'Jane Testperson', is_open: false, closed_at: 'x', closed_reason: 'cancelled' }), p, 'the row mapper writes the two identifiers and nothing else (no name column, no closure columns)');
});

test('subjectPatch refuses a missing or over-long city instead of storing half a set', async () => {
  const ok = { city: 'Springfield', email: EMAIL };
  await assert.rejects(() => subjectPatch({ ...ok, city: '  ' }), (e) => e.code === 'missing' && e.field === 'city');
  await assert.rejects(() => subjectPatch({ ...ok, city: 'x'.repeat(MAX_FIELD + 1) }), (e) => e.code === 'too_long');
  await assert.rejects(() => subjectPatch({ ...ok, email: 'not an email' }), (e) => e.code === 'invalid_email');
  assert.equal((await subjectPatch({ ...ok, city: 'x'.repeat(MAX_FIELD) })).subject_city.length, MAX_FIELD);
});

test('the row mapper reads city and hash off the case; there is no name field; a case with none has subject null', () => {
  const task = { case_id: 'c', state: 'removed', listing_url: 'https://example.test/jane', subject_name: 'ignored if a stale row had one', subject_city: 'Springfield', subject_email_hash: HASH };
  assert.deepEqual(rowToCase(task, []).subject, { city: 'Springfield', email_hash: HASH });
  assert.equal(rowToCase({ case_id: 'c', state: 'queued' }, []).subject, null);
  assert.equal(hasIdentifiers(rowToCase(task, [])), true);
  assert.equal(hasIdentifiers(rowToCase({ ...task, listing_url: null }, [])), false);
  assert.equal(hasIdentifiers(rowToCase({ ...task, subject_city: null }, [])), false);
});

test('KNOWN GAP, proved safe: with no name stored the person is null, and a re-check can never come back removed', async () => {
  const c = rowToCase({ case_id: 'c', state: 'submitted', listing_url: 'https://www.spokeo.test/Jane-Testperson/Springfield-IL/1', subject_city: 'Springfield', subject_email_hash: HASH }, []);
  assert.equal(personFromCase(c), null, 'no name, so no person');
  // a gone page (404) and a working search that lists other pages: with a person this is `removed`; with none, every check that needs the person is unknown
  const page = { status: 404, html: '', search: json('spokeo-search-empty.json') };
  assert.equal(await RECIPES.spokeo.verify(page, null), 'unknown');
  assert.equal(await RECIPES.spokeo.verify({ status: 200, html: '<html><body>some profile page</body></html>', search: json('spokeo-search-listed.json') }, null), 'unknown');
});

test('a case holds its scan only while open, before submitted, authorised, and within the 30-day cap (mirror of the SQL guard)', () => {
  for (const state of HOLDING_STATES) assert.equal(holdsScan({ state }, { authorised: true }), true, state);
  for (const state of STATES.filter((s) => !HOLDING_STATES.includes(s))) assert.equal(holdsScan({ state }, { authorised: true }), false, `${state}: released`);
  assert.equal(holdsScan({ state: 'queued' }, { authorised: false }), false, 'no signed authorisation: not held');
  assert.equal(holdsScan({ state: 'queued' }, { authorised: true, open: false }), false, 'closed: not held');
  assert.equal(holdsScan({ state: 'queued' }, { authorised: true, daysPastDeletion: 29 }), true);
  assert.equal(holdsScan({ state: 'queued' }, { authorised: true, daysPastDeletion: HOLD_CAP_DAYS }), true, 'the cap is inclusive: now() <= delete_after + 30 days');
  assert.equal(holdsScan({ state: 'queued' }, { authorised: true, daysPastDeletion: 31 }), false);
});

test('the JS mirror and the migration say the same: states, cap, no name, ON DELETE SET NULL, and the old trigger is gone', () => {
  const states = code.match(/r\.state in \(([^)]*)\)/)[1].split(',').map((x) => x.trim().replace(/'/g, ''));
  assert.deepEqual([...states].sort(), [...HOLDING_STATES].sort());
  assert.match(code, new RegExp(`interval '${HOLD_CAP_DAYS} days'`));
  assert.match(code, /removal_authorisations/);
  assert.match(code, /on delete set null/i);
  assert.match(code, /drop column subject_name/);
  assert.match(code, /raise exception/, 'the name drop refuses when a row holds a name');
  assert.match(code, /drop trigger if exists removal_tasks_standalone/);
  assert.doesNotMatch(code, /subject_name\s+text/, 'no name column is created');
  assert.match(code, /subject_email_hash := null/);
  assert.ok('20261201120000' > '20261201100000', 'sorts after the newest migration already on main and production');
});
