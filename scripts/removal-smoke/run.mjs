// MPC-11666: the ONE smoke run for the removal infrastructure. Proves, once: (1) a page renders through Browser Run and the X-Browser-Ms-Used header is recorded,
// (2) an object is written to and read back from R2, (3) a message is pushed to the queue and consumed by the deployed mpt-removal Worker (which writes a marker to R2),
// (4) an email sent to the removal alias reaches the Worker's email() handler (which writes a marker to R2).
//
// It spends real (small) money and needs Chris's credentials, so it does nothing unless called with --run. Without --run it prints the plan and checks the environment.
// Credentials come from the environment only and are never printed or written: CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN (Browser Rendering, R2, Queues edit),
// SMOKE_ALIAS_ADDRESS (the removals-<token>@ address), SMOKE_EMAIL_FROM (a verified sender), RESEND_API_KEY. SMOKE_ENABLED must be "true" on the deployed Worker for steps 3 and 4.
//   node scripts/removal-smoke/run.mjs            # dry: prints the plan and which variables are missing
//   node scripts/removal-smoke/run.mjs --run [--out result.json]
import { writeFileSync } from 'node:fs';
import { randomUUID, createHash } from 'node:crypto';

export const BUCKET = 'mpt-removal-evidence';
export const QUEUE = 'removal-jobs';
export const RENDER_URL = 'https://myprivacytool.io/';
export const REQUIRED_ENV = ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN', 'SMOKE_ALIAS_ADDRESS', 'SMOKE_EMAIL_FROM', 'RESEND_API_KEY'];
const API = 'https://api.cloudflare.com/client/v4';

export const missingEnv = (env) => REQUIRED_ENV.filter((k) => !env[k]);

export function planLines() {
  return [
    `1. Browser Run: render ${RENDER_URL} once (REST /browser-rendering/content), record the X-Browser-Ms-Used header`,
    `2. R2: PUT then GET smoke/r2/<nonce>.txt in ${BUCKET}`,
    `3. Queue: push one {type:"smoke"} message to ${QUEUE}; the deployed Worker consumes it and writes smoke/queue/<nonce>.json; poll R2 for it`,
    `4. Email: send one mail, subject "MPT-SMOKE <nonce>", to the alias; the Worker writes smoke/email/<nonce>.json; poll R2 for it`,
  ];
}

const sha = (s) => createHash('sha256').update(s).digest('hex');

export async function runSmoke({ env, fetchImpl = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => new Date().toISOString(), nonce = randomUUID(), pollMs = 3000, pollTries = 20 }) {
  const acct = env.CLOUDFLARE_ACCOUNT_ID;
  const auth = { authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}` };
  const r2 = (key) => `${API}/accounts/${acct}/r2/buckets/${BUCKET}/objects/${encodeURIComponent(key)}`;
  const result = { task: 'MPC-11666', started_at: now(), nonce, steps: {} };
  const step = async (name, fn) => {
    try { result.steps[name] = { ok: true, ...(await fn()) }; }
    catch (e) { result.steps[name] = { ok: false, error: String(e.message ?? e).slice(0, 300) }; }
  };
  const poll = async (key) => {
    for (let i = 0; i < pollTries; i++) {
      const res = await fetchImpl(r2(key), { headers: auth });
      if (res.ok) return JSON.parse(await res.text());
      await sleep(pollMs);
    }
    throw new Error(`no ${key} in R2 after ${pollTries} tries (is the Worker deployed with SMOKE_ENABLED="true"?)`);
  };

  await step('browser_run', async () => {
    const res = await fetchImpl(`${API}/accounts/${acct}/browser-rendering/content`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ url: RENDER_URL }) });
    const ms = res.headers.get('x-browser-ms-used');
    const text = await res.text();
    if (!res.ok) throw new Error(`render HTTP ${res.status}`);
    if (ms === null) throw new Error('render worked but no X-Browser-Ms-Used header');
    return { url: RENDER_URL, http_status: res.status, x_browser_ms_used: Number(ms), html_bytes: text.length, html_sha256: sha(text) };
  });

  await step('r2', async () => {
    const key = `smoke/r2/${nonce}.txt`;
    const body = `mpt-removal smoke ${nonce}`;
    const put = await fetchImpl(r2(key), { method: 'PUT', headers: { ...auth, 'content-type': 'text/plain' }, body });
    if (!put.ok) throw new Error(`R2 put HTTP ${put.status}`);
    const got = await fetchImpl(r2(key), { headers: auth });
    if (!got.ok || (await got.text()) !== body) throw new Error('R2 read-back did not match');
    return { bucket: BUCKET, key, bytes: body.length };
  });

  await step('queue', async () => {
    const list = await fetchImpl(`${API}/accounts/${acct}/queues`, { headers: auth });
    if (!list.ok) throw new Error(`queue list HTTP ${list.status}`);
    const q = (await list.json()).result?.find((x) => x.queue_name === QUEUE);
    if (!q) throw new Error(`queue ${QUEUE} not found`);
    const push = await fetchImpl(`${API}/accounts/${acct}/queues/${q.queue_id}/messages`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ body: { type: 'smoke', nonce }, content_type: 'json' }) });
    if (!push.ok) throw new Error(`queue push HTTP ${push.status}`);
    const marker = await poll(`smoke/queue/${nonce}.json`);
    return { queue: QUEUE, consumed_at: marker.consumed_at };
  });

  await step('email', async () => {
    const send = await fetchImpl('https://api.resend.com/emails', { method: 'POST', headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' }, body: JSON.stringify({ from: env.SMOKE_EMAIL_FROM, to: [env.SMOKE_ALIAS_ADDRESS], subject: `MPT-SMOKE ${nonce}`, text: 'MPC-11666 smoke test. Nothing to do.' }) });
    if (!send.ok) throw new Error(`send HTTP ${send.status}`);
    const marker = await poll(`smoke/email/${nonce}.json`);
    return { received_at: marker.received_at, size: marker.size, sha256: marker.sha256 };
  });

  result.finished_at = now();
  result.all_four_proven = ['browser_run', 'r2', 'queue', 'email'].every((k) => result.steps[k]?.ok);
  return result;
}

export function summaryLines(r) {
  const s = r.steps;
  return [
    `MPC-11666 smoke ${r.nonce}: ${r.all_four_proven ? 'ALL FOUR PROVEN' : 'NOT ALL PROVEN'}`,
    ...['browser_run', 'r2', 'queue', 'email'].map((k) => `  ${k}: ${s[k]?.ok ? 'ok' : `FAILED ${s[k]?.error ?? 'not run'}`}`),
    s.browser_run?.ok ? `  X-Browser-Ms-Used: ${s.browser_run.x_browser_ms_used} ms` : '  X-Browser-Ms-Used: not recorded',
  ];
}

async function main(argv, env) {
  if (!argv.includes('--run')) {
    console.log(planLines().join('\n'));
    const missing = missingEnv(env);
    console.log(missing.length ? `\nNot ready. Missing environment variables: ${missing.join(', ')}` : '\nEnvironment complete. Re-run with --run to spend the (small) cost and execute it once.');
    return 0;
  }
  const missing = missingEnv(env);
  if (missing.length) { console.error(`Refusing to run. Missing: ${missing.join(', ')}`); return 2; }
  const result = await runSmoke({ env });
  const out = argv.includes('--out') ? argv[argv.indexOf('--out') + 1] : 'removal-smoke-result.json';
  writeFileSync(out, JSON.stringify(result, null, 2));
  console.log(summaryLines(result).join('\n') + `\nArtefact: ${out}`);
  return result.all_four_proven ? 0 : 1;
}

if (import.meta.url === `file://${process.argv[1]}`) process.exit(await main(process.argv.slice(2), process.env));
