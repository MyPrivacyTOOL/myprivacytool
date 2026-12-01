// MPC-11671: the cron entry. It must do NOTHING unless the flag is on, the database is configured and a page fetcher was supplied. node --test, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';
import { runScheduled } from '../lib/scheduled.js';

const ON = { REMOVAL_ENABLED: 'true', SUPABASE_URL: 'https://proj.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' };
const NOW = new Date('2026-02-01T03:17:00.000Z');
const recorder = (rows = []) => {
  const calls = [];
  return { calls, fetchImpl: async (url, init = {}) => { calls.push({ url: String(url), method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : undefined }); return new Response(JSON.stringify(rows), { status: 200 }); } };
};
const fetchPage = async () => { throw new Error('must not be called'); };

test('flag off (unset, "false", "TRUE", "1"): no run and no request', async () => {
  for (const v of [undefined, 'false', 'TRUE', '1', '']) {
    const r = recorder();
    const out = await runScheduled({ ...ON, REMOVAL_ENABLED: v }, { now: NOW, fetchPage, fetchImpl: r.fetchImpl });
    assert.deepEqual(out, { ran: false, reason: 'disabled' }, String(v));
    assert.equal(r.calls.length, 0);
  }
});

test('no database configured: no run and no request', async () => {
  for (const env of [{ ...ON, SUPABASE_URL: undefined }, { ...ON, SUPABASE_SERVICE_ROLE_KEY: undefined }]) {
    const r = recorder();
    assert.deepEqual(await runScheduled(env, { now: NOW, fetchPage, fetchImpl: r.fetchImpl }), { ran: false, reason: 'no_database' });
    assert.equal(r.calls.length, 0);
  }
});

test('no page fetcher: no run and no request, so no case is ever recorded as an unknown check just because the browser layer is missing', async () => {
  const r = recorder();
  assert.deepEqual(await runScheduled(ON, { now: NOW, fetchImpl: r.fetchImpl }), { ran: false, reason: 'no_page_fetcher' });
  assert.equal(r.calls.length, 0);
});

test('everything configured, nothing due: one query and a counts-only summary', async () => {
  const r = recorder([]);
  const out = await runScheduled(ON, { now: NOW, fetchPage, fetchImpl: r.fetchImpl });
  assert.deepEqual(out, { ran: true, examined: 0, checked: 0, resumed: 0, skipped_disabled: 0, errors: 0, alerts: 0 });
  assert.equal(r.calls.length, 1);
  assert.match(r.calls[0].url, /\/rest\/v1\/removal_tasks\?/);
  assert.match(r.calls[0].url, /next_check_at=lte\.2026-02-01T03%3A17%3A00\.000Z/);
});

test('a due case with no submitted event is an error on that case only: nothing is checked, and only an error code is written back', async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : undefined });
    if (/removal_tasks\?select/.test(String(url))) return new Response(JSON.stringify([{ case_id: 'c1', state: 'submitted', recipe_id: 'spokeo', recipe_version: 1, listing_url: 'https://x.test/jane', broker_name: 'Spokeo', next_check_at: '2026-01-15T00:00:00.000Z', attempts: 0 }]), { status: 200 });
    if (/removal_events\?select=case_id/.test(String(url))) return new Response('[]', { status: 200 });
    return new Response(null, { status: 204 });
  };
  const out = await runScheduled(ON, { now: NOW, fetchPage, fetchImpl });
  assert.equal(out.errors, 1);
  assert.equal(out.checked, 0);
  const patch = calls.find((c) => c.method === 'PATCH');
  assert.deepEqual(patch.body, { last_error: 'no_submitted_at' });
  assert.ok(!calls.some((c) => c.method === 'POST'), 'no event or evidence was written');
});

test('the Worker exports a scheduled handler that does not throw and does not fetch with nothing configured, and fetch stays 404', async () => {
  const waits = [];
  await worker.scheduled({ scheduledTime: NOW.getTime() }, { REMOVAL_ENABLED: 'false' }, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  assert.equal(waits.length, 1);
  assert.equal((await worker.fetch()).status, 404);
});

test('one run never asks for more cases than the slowest recipe\'s per-hour rate limit, however large the limit passed', async () => {
  const { maxCasesPerRun } = await import('../lib/scheduled.js');
  const { RECIPES } = await import('../recipes/index.js');
  assert.equal(maxCasesPerRun(), Math.min(...Object.values(RECIPES).map((r) => r.rateLimitPerHour)));
  assert.ok(maxCasesPerRun() >= 1 && maxCasesPerRun() <= 600);
  const r = recorder([]);
  await runScheduled(ON, { now: NOW, fetchPage, fetchImpl: r.fetchImpl, limit: 500 });
  assert.match(r.calls[0].url, new RegExp(`limit=${maxCasesPerRun()}(&|$)`));
});
