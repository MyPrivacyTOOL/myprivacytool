// MPC-11666 follow-up: R2 evidence must not outlive its case. node --test, no network: a fake bucket (paged list, batch delete) and a fake fetch for the database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { caseIdFromKey, deleteCaseEvidence, reconcileEvidence, runEvidenceCleanup, EVIDENCE_PREFIX } from '../lib/evidenceCleanup.js';
import { runScheduled } from '../lib/scheduled.js';

const id = (n) => `1166b000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const NOW = Date.parse('2026-12-01T12:00:00.000Z');
const OLD = new Date(NOW - 5 * 3600000);   // 5 hours old
const FRESH = new Date(NOW - 60000);       // a minute old

function bucket(objects, { pageLimit = 1000 } = {}) {
  const store = new Map(objects.map((o) => [o.key, o]));
  const calls = { list: [], delete: [] };
  return {
    store, calls,
    async list({ prefix = '', cursor, limit = 1000 }) {
      calls.list.push({ prefix, cursor, limit });
      const keys = [...store.keys()].filter((k) => k.startsWith(prefix)).sort();
      const start = cursor ? keys.indexOf(cursor) + 1 : 0;
      const take = keys.slice(start, start + Math.min(limit, pageLimit));
      const truncated = start + take.length < keys.length;
      return { objects: take.map((k) => store.get(k)), truncated, cursor: truncated ? take[take.length - 1] : undefined };
    },
    async delete(keys) { const ks = Array.isArray(keys) ? keys : [keys]; calls.delete.push(ks); for (const k of ks) store.delete(k); },
  };
}
const obj = (caseId, n, uploaded = OLD) => ({ key: `${EVIDENCE_PREFIX}${caseId}/${String(n).padStart(3, '0')}-after-screenshot.png`, uploaded });

test('caseIdFromKey reads our keys and nothing else', () => {
  assert.equal(caseIdFromKey(`removal/${id(1)}/001-after-html.html`), id(1));
  for (const k of ['', 'removal/', `removal/${id(1)}`, `removal/${id(1)}/a/b.png`, `other/${id(1)}/x.png`, 'removal/not-a-uuid/x.png', `removal/${id(1).toUpperCase()}/x.png`, null, undefined]) assert.equal(caseIdFromKey(k), null, String(k));
});

test('deleteCaseEvidence: deletes every object of that case across pages, and no other case', async () => {
  const b = bucket([...Array.from({ length: 7 }, (_, i) => obj(id(1), i)), ...Array.from({ length: 3 }, (_, i) => obj(id(2), i))], { pageLimit: 3 });
  const r = await deleteCaseEvidence({ bucket: b, caseId: id(1), pageSize: 3 });
  assert.deepEqual(r, { deleted: 7 });
  assert.equal([...b.store.keys()].filter((k) => k.includes(id(1))).length, 0);
  assert.equal([...b.store.keys()].filter((k) => k.includes(id(2))).length, 3, 'the other case is untouched');
  assert.ok(b.calls.list.every((c) => c.prefix === `removal/${id(1)}/`), 'only ever listed that case prefix');
});

test('deleteCaseEvidence: a bad id never widens the prefix, and a missing bucket is an error', async () => {
  const b = bucket([obj(id(1), 1)]);
  for (const bad of ['', 'removal', id(1).slice(0, 35), `${id(1)}/`, '../', '*', null, undefined, 123]) {
    await assert.rejects(() => deleteCaseEvidence({ bucket: b, caseId: bad }), /bad case id/, String(bad));
  }
  assert.equal(b.calls.list.length, 0, 'no listing was made for a bad id');
  assert.equal(b.store.size, 1);
  await assert.rejects(() => deleteCaseEvidence({ bucket: null, caseId: id(1) }), /no bucket/);
});

test('deleteCaseEvidence: a delete that does not take effect stops instead of looping', async () => {
  const b = bucket([obj(id(1), 1)]);
  b.delete = async () => {}; // silently does nothing
  await assert.rejects(() => deleteCaseEvidence({ bucket: b, caseId: id(1), maxRounds: 5 }), /did not converge/);
  assert.equal(b.calls.list.length, 5);
});

const present = (...ids) => async (asked) => asked.filter((x) => ids.includes(x));

test('reconcile: a dry run reports orphans and deletes nothing', async () => {
  const b = bucket([obj(id(1), 1), obj(id(1), 2), obj(id(2), 1), obj(id(3), 1), obj(id(4), 1), obj(id(5), 1), obj(id(6), 1)]);
  const r = await reconcileEvidence({ bucket: b, caseIdsPresent: present(id(1), id(2), id(3), id(4), id(5)), now: NOW });
  assert.deepEqual({ ok: r.ok, apply: r.apply, case_ids: r.case_ids, orphan_cases: r.orphan_cases, orphan_objects: r.orphan_objects, deleted: r.deleted, refused: r.refused }, { ok: true, apply: false, case_ids: 6, orphan_cases: 1, orphan_objects: 1, deleted: 0, refused: null });
  assert.equal(b.calls.delete.length, 0);
});

test('reconcile: apply deletes only the objects of cases that no longer exist', async () => {
  const b = bucket([obj(id(1), 1), obj(id(1), 2), obj(id(2), 1), obj(id(3), 1), obj(id(4), 1), obj(id(5), 1), obj(id(6), 1), obj(id(6), 2)]);
  const r = await reconcileEvidence({ bucket: b, caseIdsPresent: present(id(1), id(2), id(3), id(4), id(5)), apply: true, now: NOW });
  assert.equal(r.deleted, 2);
  assert.deepEqual([...b.store.keys()].filter((k) => k.includes(id(6))), []);
  assert.equal([...b.store.keys()].filter((k) => !k.includes(id(6))).length, 6, 'every object of an existing case is still there');
});

test('reconcile: young objects, foreign keys and unparsable keys are never deleted', async () => {
  const b = bucket([
    obj(id(1), 1), obj(id(2), 1), obj(id(3), 1), obj(id(4), 1), obj(id(5), 1), obj(id(6), 1),
    obj(id(9), 1, FRESH),                                   // orphan but only a minute old: it may be mid-write
    { key: 'removal/readme.txt', uploaded: OLD },           // not ours
    { key: `removal/${id(8)}/nested/x.png`, uploaded: OLD }, // not our key shape
    { key: `removal/${id(7)}/001-after-html.html`, uploaded: undefined }, // unknown age
  ]);
  const r = await reconcileEvidence({ bucket: b, caseIdsPresent: present(id(1), id(2), id(3), id(4), id(5), id(6)), apply: true, now: NOW });
  assert.equal(r.deleted, 0);
  assert.equal(r.too_new, 2);
  assert.equal(r.unparsed, 2);
  assert.equal(b.store.size, 10);
});

test('reconcile: a failed lookup deletes nothing', async () => {
  const b = bucket([obj(id(1), 1), obj(id(2), 1)]);
  const r = await reconcileEvidence({ bucket: b, caseIdsPresent: async () => { throw new Error('supabase_http_500'); }, apply: true, now: NOW });
  assert.equal(r.ok, false);
  assert.equal(r.refused, 'lookup_failed');
  assert.equal(b.store.size, 2);
});

test('reconcile: a lookup that says almost nothing exists is refused (it looks like a failure, not a mass deletion)', async () => {
  const b = bucket(Array.from({ length: 10 }, (_, i) => obj(id(i + 1), 1)));
  const r = await reconcileEvidence({ bucket: b, caseIdsPresent: async () => [], apply: true, now: NOW });
  assert.equal(r.refused, 'too_many_orphans');
  assert.equal(r.deleted, 0);
  assert.equal(b.store.size, 10);
});

test('reconcile: the delete cap bounds one run', async () => {
  const objs = [...Array.from({ length: 10 }, (_, i) => obj(id(i + 1), 1)), ...Array.from({ length: 4 }, (_, i) => obj(id(100 + i), 1))];
  const b = bucket(objs);
  const keep = Array.from({ length: 10 }, (_, i) => id(i + 1));
  const r = await reconcileEvidence({ bucket: b, caseIdsPresent: present(...keep), apply: true, maxDeletes: 2, now: NOW });
  assert.equal(r.deleted, 2);
  assert.equal(r.refused, 'delete_cap_reached');
  assert.equal(b.store.size, 12);
});

test('reconcile: the lookup is asked in chunks, and the result carries counts only', async () => {
  const objs = Array.from({ length: 250 }, (_, i) => obj(id(i + 1), 1));
  const b = bucket(objs, { pageLimit: 100 });
  const asked = [];
  const r = await reconcileEvidence({ bucket: b, caseIdsPresent: async (ids) => { asked.push(ids.length); return ids; }, now: NOW });
  assert.deepEqual(asked, [100, 100, 50]);
  assert.equal(r.case_ids, 250);
  assert.equal(r.orphan_cases, 0);
  const text = JSON.stringify(r);
  assert.ok(!text.includes('1166b000') && !text.includes('removal/'), 'no case id and no key in the result');
});

// ---- the cron step ----
const ENV = { REMOVAL_ENABLED: 'true', SUPABASE_URL: 'https://proj.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' };
function dbFake(existing) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(String(url)); calls.push({ method: init.method ?? 'GET', path: u.pathname, search: u.search });
    const wanted = decodeURIComponent((u.searchParams.get('case_id') || '').replace(/^in\.\(|\)$/g, '')).split(',').filter(Boolean);
    return new Response(JSON.stringify(wanted.filter((w) => existing.includes(w)).map((case_id) => ({ case_id }))), { status: 200 });
  };
  return { calls, fetchImpl };
}
const six = Array.from({ length: 6 }, (_, i) => id(i + 1));

test('runEvidenceCleanup: does nothing without the bucket, with the switch off, or without the database', async () => {
  const f = dbFake(six);
  assert.equal(await runEvidenceCleanup({ ...ENV }, { now: NOW, fetchImpl: f.fetchImpl }), null);
  const b = bucket([obj(id(1), 1)]);
  assert.equal(await runEvidenceCleanup({ ...ENV, EVIDENCE: b, REMOVAL_ENABLED: 'false' }, { now: NOW, fetchImpl: f.fetchImpl }), null);
  assert.equal(await runEvidenceCleanup({ ...ENV, EVIDENCE: b, SUPABASE_URL: undefined }, { now: NOW, fetchImpl: f.fetchImpl }), null);
  assert.equal(f.calls.length, 0);
});

test('runEvidenceCleanup: a dry run by default; EVIDENCE_CLEANUP_APPLY exactly "true" deletes; anything else does not', async () => {
  const mk = () => bucket([...six.map((c) => obj(c, 1)), obj(id(50), 1)]);
  let b = mk(), f = dbFake(six);
  let r = await runEvidenceCleanup({ ...ENV, EVIDENCE: b }, { now: NOW, fetchImpl: f.fetchImpl });
  assert.equal(r.apply, false); assert.equal(r.orphan_objects, 1); assert.equal(b.store.size, 7);
  for (const v of ['TRUE', 'True', '1', 'yes', ' true']) {
    b = mk(); r = await runEvidenceCleanup({ ...ENV, EVIDENCE: b, EVIDENCE_CLEANUP_APPLY: v }, { now: NOW, fetchImpl: dbFake(six).fetchImpl });
    assert.equal(r.apply, false, v); assert.equal(b.store.size, 7, v);
  }
  b = mk(); r = await runEvidenceCleanup({ ...ENV, EVIDENCE: b, EVIDENCE_CLEANUP_APPLY: 'true' }, { now: NOW, fetchImpl: dbFake(six).fetchImpl });
  assert.equal(r.apply, true); assert.equal(r.deleted, 1); assert.equal(b.store.size, 6);
});

test('runEvidenceCleanup: a database error is reported as a refusal, never thrown, and deletes nothing', async () => {
  const b = bucket(six.map((c) => obj(c, 1)));
  const r = await runEvidenceCleanup({ ...ENV, EVIDENCE: b, EVIDENCE_CLEANUP_APPLY: 'true' }, { now: NOW, fetchImpl: async () => new Response('', { status: 500 }) });
  assert.equal(r.ok, false);
  assert.equal(b.store.size, 6);
});

test('the scheduled run: unchanged without the bucket; with it the cleanup result rides along, even when no page fetcher exists', async () => {
  const f = dbFake(six);
  assert.deepEqual(await runScheduled({ ...ENV }, { now: new Date(NOW), fetchImpl: f.fetchImpl }), { ran: false, reason: 'no_page_fetcher' });
  const b = bucket([...six.map((c) => obj(c, 1)), obj(id(50), 1)]);
  const out = await runScheduled({ ...ENV, EVIDENCE: b }, { now: new Date(NOW), fetchImpl: f.fetchImpl });
  assert.equal(out.ran, false); assert.equal(out.reason, 'no_page_fetcher');
  assert.equal(out.cleanup.apply, false); assert.equal(out.cleanup.orphan_objects, 1);
  assert.equal(b.store.size, 7, 'dry run: nothing deleted');
});
