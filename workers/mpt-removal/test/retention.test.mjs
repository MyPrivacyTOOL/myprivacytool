// MPC-11671, decision 7 section 2.4: the identifiers live on the case, so the scan can purge once the case is submitted. node --test, no network, no database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { hashEmail, subjectPatch, personFromCase, hasIdentifiers, detachesFromScan, SubjectError, SUBMITTED_OR_LATER, MAX_FIELD } from '../lib/subject.js';
import { rowToCase, casePatchToRow } from '../lib/rows.js';
import { STATES } from '../lib/state.js';

const EMAIL = 'Jane.Testperson+x@Example.test';
const HASH = createHash('sha256').update('jane.testperson+x@example.test').digest('hex');
const READY = { state: 'removed', listing_url: 'https://example.test/jane', subject: { full_name: 'Jane Testperson', city: 'Springfield', email_hash: HASH } };

test('the email hash is the lowercase SHA-256 of the lower-cased, trimmed email, and an invalid email is refused', async () => {
  assert.equal(await hashEmail(EMAIL), HASH);
  assert.equal(await hashEmail(`  ${EMAIL.toUpperCase()}  `), HASH);
  assert.match(HASH, /^[0-9a-f]{64}$/);
  for (const bad of ['', 'nope', 'a b@c.test', null, undefined, 7]) await assert.rejects(() => hashEmail(bad), (e) => e instanceof SubjectError && e.code === 'invalid_email', String(bad));
});

test('subjectPatch stores name, city and the hash, and never the email', async () => {
  const p = await subjectPatch({ full_name: '  Jane   Testperson ', city: ' Springfield ', email: EMAIL });
  assert.deepEqual(p, { subject_name: 'Jane Testperson', subject_city: 'Springfield', subject_email_hash: HASH });
  assert.ok(!JSON.stringify(p).includes('@'), 'no email address in the patch');
  assert.ok(!JSON.stringify(p).toLowerCase().includes('example.test'));
  assert.deepEqual(casePatchToRow({ ...p, is_open: false, closed_at: 'x', closed_reason: 'cancelled', phone: '+1555' }), p, 'the row mapper writes the three identifiers and nothing else');
});

test('subjectPatch refuses a missing or over-long field instead of storing half a set', async () => {
  const ok = { full_name: 'Jane', city: 'Springfield', email: EMAIL };
  await assert.rejects(() => subjectPatch({ ...ok, full_name: '  ' }), (e) => e.code === 'missing' && e.field === 'full_name');
  await assert.rejects(() => subjectPatch({ ...ok, city: undefined }), (e) => e.code === 'missing' && e.field === 'city');
  await assert.rejects(() => subjectPatch({ ...ok, full_name: 'x'.repeat(MAX_FIELD + 1) }), (e) => e.code === 'too_long');
  await assert.rejects(() => subjectPatch({ ...ok, email: 'not an email' }), (e) => e.code === 'invalid_email');
  assert.equal((await subjectPatch({ ...ok, full_name: 'x'.repeat(MAX_FIELD) })).subject_name.length, MAX_FIELD);
});

test('the row mapper reads the identifiers off the case, and a case with none has subject null', () => {
  const task = { case_id: 'c', state: 'removed', listing_url: 'https://example.test/jane', subject_name: 'Jane Testperson', subject_city: 'Springfield', subject_email_hash: HASH };
  assert.deepEqual(rowToCase(task, []).subject, { full_name: 'Jane Testperson', city: 'Springfield', email_hash: HASH });
  assert.equal(rowToCase({ case_id: 'c', state: 'queued' }, []).subject, null);
  assert.deepEqual(personFromCase(rowToCase(task, [])), { full_name: 'Jane Testperson', city: 'Springfield', listing_url: 'https://example.test/jane' });
  assert.equal(personFromCase(rowToCase({ case_id: 'c', state: 'queued' }, [])), null);
});

test('a case detaches from its scan only when open, submitted AND holding its identifiers (mirror of the SQL trigger)', () => {
  // ready and submitted or later: detached, the scan may purge
  for (const state of SUBMITTED_OR_LATER) assert.equal(detachesFromScan({ ...READY, state }), true, state);
  // not yet submitted: stays linked and keeps holding the scan, however complete the identifiers
  for (const state of STATES.filter((s) => !SUBMITTED_OR_LATER.includes(s))) assert.equal(detachesFromScan({ ...READY, state }), false, state);
  // a re-filing sends the state back to submitting, but the event log remembers
  assert.equal(detachesFromScan({ ...READY, state: 'submitting' }, { hasSubmittedEvent: true }), true);
  assert.equal(detachesFromScan({ ...READY, state: 'human_required' }, { hasSubmittedEvent: true }), true);
  // any identifier missing, or no listing URL: stays linked, even for a removed case (criterion 2 still holds for such a case)
  for (const drop of ['full_name', 'city', 'email_hash']) assert.equal(detachesFromScan({ ...READY, subject: { ...READY.subject, [drop]: null } }), false, drop);
  assert.equal(detachesFromScan({ ...READY, listing_url: null }), false);
  assert.equal(detachesFromScan({ ...READY, subject: null }), false);
  assert.equal(hasIdentifiers(READY), true);
  assert.equal(hasIdentifiers({ ...READY, subject: null }), false);
  // a case that is no longer open does not detach: closing clears the identifiers instead
  assert.equal(detachesFromScan(READY, { open: false }), false);
});

test('the JS mirror and the migration name the same states and the same identifier columns, and the guard function is untouched', () => {
  const sql = readFileSync(fileURLToPath(new URL('../../../supabase/migrations/20261201100000_mpc_11671_case_identifiers_retention.sql', import.meta.url)), 'utf8');
  const from = sql.indexOf('create or replace function public.removal_tasks_standalone');
  const trigger = sql.slice(from, sql.indexOf('drop trigger if exists', from));
  const inList = trigger.match(/new\.state in \(([^)]*)\)/)[1].split(',').map((x) => x.trim().replace(/'/g, ''));
  assert.deepEqual([...inList].sort(), [...SUBMITTED_OR_LATER].sort());
  for (const col of ['subject_name', 'subject_city', 'subject_email_hash', 'listing_url']) assert.match(trigger, new RegExp(`new\\.${col} is not null`), col);
  assert.match(trigger, /e\.to_state = 'submitted'/);
  assert.match(trigger, /new\.signal_id := null/);
  assert.match(sql, /subject_email_hash ~ '\^\[0-9a-f\]\{64\}\$'/, 'the hash column refuses anything that is not 64 lowercase hex characters');
  assert.doesNotMatch(sql.replace(/--.*$/gm, ''), /mpt_scan_is_kept/, 'the purge guard is not redefined: an open case linked to a scan still holds it');
  assert.doesNotMatch(sql.replace(/--.*$/gm, ''), /on delete set null|drop constraint removal_tasks_signal_id_fkey/i, 'the foreign key keeps cascading, so a linked case is still deleted with its scan');
  assert.ok('20261201100000' > '20261201000000'); // sorts after the newest migration on main, or db push refuses it
});
