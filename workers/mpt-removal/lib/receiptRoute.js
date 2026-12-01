// MPC-11671: the read-only receipt page, mounted at GET /receipt/<case_id>.<token> by index.js. It shows a listing URL, so it is closed unless the caller holds the token.
//
// The token is HMAC-SHA256(RECEIPT_TOKEN_SECRET, "receipt:v1:" + case_id), base64url. It needs no table: the Worker recomputes it and compares in constant time. The cost: one link
// cannot be revoked alone (rotating the secret revokes every link). Whoever sends a person their link mints the token with receiptToken(); there is no route that mints one.
//
// Closed unless ALL of these hold, and every refusal is the SAME 404 (same body and headers), so a probe cannot tell a wrong token from an unknown case or a switched-off engine:
//   REMOVAL_ENABLED is exactly "true";  RECEIPT_TOKEN_SECRET, REPORT_SIGNING_KEY, SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set;  the token matches;  the case has events.
// A bad token never reaches the database. The receipt is rebuilt from removal_events + removal_evidence only (buildReceiptFromRows) and signed with the existing scheme
// (shared/signed-report/signing.ts); nothing is stored. A database failure for a valid token is a generic 503 with no detail.

import { importSigningKey, b64u, fromB64u } from '../../../shared/signed-report/signing.ts';
import { removalEnabled } from './flag.js';
import { removalDb } from './db.js';
import { buildReceiptFromRows, signReceipt, handleReceiptRequest, ReceiptRebuildError } from './receipt.js';

const PATH = /^\/receipt\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_-]{43})$/;
const enc = encodeURIComponent;
const te = new TextEncoder();

const HEADERS = { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' };
const notFound = () => new Response('Not found', { status: 404, headers: HEADERS });

const hmacKey = (secret, usage) => crypto.subtle.importKey('raw', te.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [usage]);
const message = (caseId) => te.encode(`receipt:v1:${caseId}`);

/** Mint the token for a case's receipt link. Server side only. */
export async function receiptToken(secret, caseId) {
  if (!secret || !caseId) throw new Error('receiptToken: secret and case id are required');
  return b64u(new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(secret, 'sign'), message(caseId))));
}

/** Constant-time check (WebCrypto verify). Any malformed token is simply false. */
export async function receiptTokenValid(secret, caseId, token) {
  try {
    return await crypto.subtle.verify('HMAC', await hmacKey(secret, 'verify'), fromB64u(token), message(caseId));
  } catch {
    return false;
  }
}

/** Returns a Response for /receipt/..., or null for any other path (the caller answers those). */
export async function routeReceipt(request, env, { fetchImpl, now } = {}) {
  if (!request?.url) return null;
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/receipt/') && url.pathname !== '/receipt') return null;
  if (request.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: { ...HEADERS, allow: 'GET' } });
  if (!removalEnabled(env)) return notFound();
  if (!env?.RECEIPT_TOKEN_SECRET || !env?.REPORT_SIGNING_KEY || !env?.SUPABASE_URL || !env?.SUPABASE_SERVICE_ROLE_KEY) return notFound();
  const m = PATH.exec(url.pathname);
  if (!m) return notFound();
  const [, caseId, token] = m;
  if (!(await receiptTokenValid(env.RECEIPT_TOKEN_SECRET, caseId, token))) return notFound(); // before any database call

  let signed;
  try {
    const { call } = removalDb(env, fetchImpl);
    const events = await call('removal_events', 'GET', `case_id=eq.${enc(caseId)}&select=*&order=created_at.asc`);
    if (!Array.isArray(events) || events.length === 0) return notFound();
    const evidence = await call('removal_evidence', 'GET', `case_id=eq.${enc(caseId)}&select=*`);
    const receipt = buildReceiptFromRows(events, Array.isArray(evidence) ? evidence : []);
    signed = await signReceipt(receipt, await importSigningKey(env.REPORT_SIGNING_KEY), { now });
  } catch (e) {
    if (e instanceof ReceiptRebuildError) return notFound(); // the tables do not line up: show nothing rather than a guess
    return new Response('Unavailable', { status: 503, headers: HEADERS });
  }
  const trustedPublicKeys = String(env.REPORT_SIGNING_PUBLIC_KEYS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return handleReceiptRequest(request, { loadSigned: async () => signed, trustedPublicKeys });
}
