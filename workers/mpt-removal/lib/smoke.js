// MPC-11666: smoke-test handlers for the queue consumer and the Email Worker. They exist ONLY to prove the plumbing once (queue -> Worker -> R2, alias -> Worker -> R2).
// Gated by SMOKE_ENABLED: only the exact string "true" is on (wrangler.toml sets "false"; Chris turns it on for the one smoke run and back off after).
// Privacy: an email is never stored. Only its subject (a random test nonce), size and sha256 are written. Nothing real is ever read from or sent to a person.

export const smokeEnabled = (env) => env?.SMOKE_ENABLED === 'true';
export const NONCE_RE = /^[a-f0-9-]{8,64}$/;
export const SUBJECT_RE = /^MPT-SMOKE ([a-f0-9-]{8,64})$/;
export const MAX_EMAIL_BYTES = 262144;

const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
export const queueKey = (nonce) => `smoke/queue/${nonce}.json`;
export const emailKey = (nonce) => `smoke/email/${nonce}.json`;

async function putJson(env, key, value) {
  await env.EVIDENCE.put(key, JSON.stringify(value), { httpMetadata: { contentType: 'application/json' } });
}

/** Queue consumer. Anything that is not a smoke message is retried (never acked), so a stray real job is not lost while the engine is off. */
export async function smokeQueue(batch, env, now = () => new Date().toISOString()) {
  for (const msg of batch.messages) {
    const body = msg.body;
    if (!smokeEnabled(env) || body?.type !== 'smoke' || !NONCE_RE.test(String(body?.nonce ?? ''))) { msg.retry(); continue; }
    await putJson(env, queueKey(body.nonce), { nonce: body.nonce, consumed_at: now(), queue: batch.queue, message_id: msg.id, attempts: msg.attempts ?? null });
    msg.ack();
  }
}

/** Email Worker. Rejects (at SMTP time) anything that is not a smoke mail while the switch is on; rejects everything while it is off. */
export async function smokeEmail(message, env, now = () => new Date().toISOString()) {
  if (!smokeEnabled(env)) { message.setReject('Mailbox not in service'); return; }
  const m = SUBJECT_RE.exec(message.headers?.get('subject') ?? '');
  if (!m) { message.setReject('Mailbox not in service'); return; }
  if (message.rawSize > MAX_EMAIL_BYTES) { message.setReject('Message too large'); return; }
  const bytes = new Uint8Array(await new Response(message.raw).arrayBuffer());
  const digest = hex(await crypto.subtle.digest('SHA-256', bytes));
  await putJson(env, emailKey(m[1]), { nonce: m[1], received_at: now(), size: bytes.length, sha256: digest });
}
