// MPC-11666: the smoke script against a fake Cloudflare/Resend. Proves the flow, the header capture and that a missing piece fails loudly. No network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSmoke, missingEnv, summaryLines, planLines } from './run.mjs';

const ENV = { CLOUDFLARE_ACCOUNT_ID: 'acct', CLOUDFLARE_API_TOKEN: 'tok', SMOKE_ALIAS_ADDRESS: 'a@x.test', SMOKE_EMAIL_FROM: 'f@x.test', RESEND_API_KEY: 're' };
const json = (o, init) => new Response(JSON.stringify(o), init);

function fakeCloud({ workerLive = true, header = '4321' } = {}) {
  const r2 = new Map(); const calls = [];
  const f = async (url, init = {}) => {
    const u = String(url); const method = init.method ?? 'GET'; calls.push(`${method} ${u}`);
    if (u.endsWith('/browser-rendering/content')) return new Response('<html>hi</html>', { status: 200, headers: header === null ? {} : { 'X-Browser-Ms-Used': header } });
    const m = /\/r2\/buckets\/mpt-removal-evidence\/objects\/(.+)$/.exec(u);
    if (m) { const key = decodeURIComponent(m[1]); if (method === 'PUT') { r2.set(key, init.body); return json({ success: true }); } return r2.has(key) ? new Response(r2.get(key)) : new Response('', { status: 404 }); }
    if (u.endsWith('/queues')) return json({ result: [{ queue_name: 'removal-jobs', queue_id: 'qid' }] });
    if (u.endsWith('/queues/qid/messages')) { const b = JSON.parse(init.body).body; if (workerLive) r2.set(`smoke/queue/${b.nonce}.json`, JSON.stringify({ consumed_at: 'T' })); return json({ success: true }); }
    if (u === 'https://api.resend.com/emails') { const n = JSON.parse(init.body).subject.split(' ')[1]; if (workerLive) r2.set(`smoke/email/${n}.json`, JSON.stringify({ received_at: 'T', size: 9, sha256: 'ab' })); return json({ id: 'e' }); }
    return new Response('', { status: 500 });
  };
  return { f, calls, r2 };
}
const run = (cloud, extra = {}) => runSmoke({ env: ENV, fetchImpl: cloud.f, sleep: async () => {}, nonce: 'abcdef12-0000', pollTries: 2, now: () => 'T', ...extra });

test('all four proven, and the X-Browser-Ms-Used header is recorded', async () => {
  const r = await run(fakeCloud());
  assert.equal(r.all_four_proven, true);
  assert.equal(r.steps.browser_run.x_browser_ms_used, 4321);
  assert.ok(summaryLines(r)[0].includes('ALL FOUR PROVEN') && summaryLines(r).join().includes('4321 ms'));
});

test('no header, or no deployed Worker, means NOT proven (fails loudly, never a silent pass)', async () => {
  const noHeader = await run(fakeCloud({ header: null }));
  assert.equal(noHeader.steps.browser_run.ok, false); assert.equal(noHeader.all_four_proven, false);
  const noWorker = await run(fakeCloud({ workerLive: false }));
  assert.equal(noWorker.steps.r2.ok, true); assert.equal(noWorker.steps.queue.ok, false); assert.equal(noWorker.steps.email.ok, false);
  assert.match(noWorker.steps.queue.error, /SMOKE_ENABLED/);
});

test('the token never appears in the result, and the dry plan needs no credentials', async () => {
  const r = await run(fakeCloud());
  assert.ok(!JSON.stringify(r).includes('tok') && !JSON.stringify(r).includes('"re"'));
  assert.equal(planLines().length, 4);
  assert.deepEqual(missingEnv({}), ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN', 'SMOKE_ALIAS_ADDRESS', 'SMOKE_EMAIL_FROM', 'RESEND_API_KEY']);
});
