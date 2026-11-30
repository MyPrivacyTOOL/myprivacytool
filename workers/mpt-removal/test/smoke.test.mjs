// MPC-11666: the smoke handlers. In-memory R2, queue messages and email; nothing leaves the process.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';
import { smokeQueue, smokeEmail, smokeEnabled, queueKey, emailKey } from '../lib/smoke.js';

const NONCE = '3f2a9c1e-5b7d-4e8a-9c0f-1a2b3c4d5e6f';
const mkEnv = (on) => { const store = new Map(); return { SMOKE_ENABLED: on, store, EVIDENCE: { put: async (k, v) => { store.set(k, v); } } }; };
const mkMsg = (body) => ({ body, id: 'm1', attempts: 1, acked: false, retried: false, ack() { this.acked = true; }, retry() { this.retried = true; } });
const mkMail = (subject, raw = 'hello') => ({ headers: new Headers({ subject }), raw: new Response(raw).body, rawSize: raw.length, rejected: null, setReject(r) { this.rejected = r; } });

test('only the exact string "true" turns the smoke handlers on', () => {
  assert.equal(smokeEnabled({ SMOKE_ENABLED: 'true' }), true);
  for (const v of ['false', 'TRUE', '1', '', undefined]) assert.equal(smokeEnabled({ SMOKE_ENABLED: v }), false);
});

test('queue: a smoke message is consumed, acked and leaves a marker in R2', async () => {
  const env = mkEnv('true'); const m = mkMsg({ type: 'smoke', nonce: NONCE });
  await smokeQueue({ queue: 'removal-jobs', messages: [m] }, env, () => 'T');
  assert.equal(m.acked, true);
  assert.deepEqual(JSON.parse(env.store.get(queueKey(NONCE))), { nonce: NONCE, consumed_at: 'T', queue: 'removal-jobs', message_id: 'm1', attempts: 1 });
});

test('queue: switch off, or a non-smoke or malformed message, is retried and never acked or written', async () => {
  for (const [on, body] of [['false', { type: 'smoke', nonce: NONCE }], ['true', { type: 'removal', case_id: 'x' }], ['true', { type: 'smoke', nonce: '../../x' }], ['true', null]]) {
    const env = mkEnv(on); const m = mkMsg(body);
    await smokeQueue({ queue: 'removal-jobs', messages: [m] }, env);
    assert.equal(m.retried, true); assert.equal(m.acked, false); assert.equal(env.store.size, 0);
  }
});

test('email: a smoke mail stores only nonce, size and sha256 (no body, no addresses)', async () => {
  const env = mkEnv('true'); const mail = mkMail(`MPT-SMOKE ${NONCE}`, 'secret body');
  await smokeEmail(mail, env, () => 'T');
  assert.equal(mail.rejected, null);
  const row = JSON.parse(env.store.get(emailKey(NONCE)));
  assert.deepEqual(Object.keys(row).sort(), ['nonce', 'received_at', 'sha256', 'size']);
  assert.equal(row.size, 11); assert.match(row.sha256, /^[a-f0-9]{64}$/);
  assert.ok(!env.store.get(emailKey(NONCE)).includes('secret'));
});

test('email: switch off, a wrong subject or an oversize mail is rejected and nothing is written', async () => {
  for (const [on, subject, raw] of [['false', `MPT-SMOKE ${NONCE}`, 'x'], ['true', 'Hello', 'x'], ['true', `MPT-SMOKE ${NONCE}`, 'x'.repeat(262145)]]) {
    const env = mkEnv(on); const mail = mkMail(subject, raw);
    await smokeEmail(mail, env);
    assert.ok(mail.rejected); assert.equal(env.store.size, 0);
  }
});

test('the default export routes queue and email to the smoke handlers and still 404s on fetch', async () => {
  assert.equal((await worker.fetch()).status, 404);
  assert.equal(typeof worker.queue, 'function'); assert.equal(typeof worker.email, 'function');
  const mail = mkMail(`MPT-SMOKE ${NONCE}`); await worker.email(mail, mkEnv('false')); assert.ok(mail.rejected);
});
