// MPC-11671 (F4): the receipt for one case. A JSON document signed with the EXISTING scheme (shared/signed-report/signing.ts: Ed25519 over the
// canonical form of { issuer, signed_at, report }); this file adds no signing code. Every evidence hash sits inside `report`, so changing one hash,
// the status or a date breaks the signature.
//
// Wording rule (decision 7, MPC-11667c): removal is not a permanent property, so a receipt never shows "removed" as a standing status. It shows three dates:
//   removed on 14 Nov 2026 · last verified clean 26 Nov 2026 · next check 26 Dec 2026
// and only for a case whose latest check named BOTH removal signals. A case that was clean and is found listed again reads "re-listed — re-filing". Every other
// case reads 'unconfirmed' and the text never uses the word removed. The stored state alone is not trusted for it: see receiptStatus().
// The report's keys for the dates are first_clean_on / last_verified_clean / next_check, so an unconfirmed receipt contains no "removed" anywhere.

import { signReport, verifySignedReport } from '../../../shared/signed-report/signing.ts';
import { REMOVAL_SIGNALS, MIN_REMOVAL_SIGNALS } from './recipe.js';
import { nextCheckAt, nextCheckAfter } from './schedule.js';

export const RECEIPT_SCHEMA = 'mpt.removal-receipt/1';

const str = (v) => (typeof v === 'string' && v !== '' ? v : null);
const int = (v) => (Number.isInteger(v) ? v : null);
const bySeq = (checks) => [...checks].sort((a, b) => a.check_index - b.check_index);
const lastOf = (checks) => bySeq(checks).at(-1) ?? null;

/** A check is clean only if it says removed AND names every removal signal. One signal, or a stored verdict alone, is not enough. */
const isClean = (c) => {
  const signals = new Set(Array.isArray(c?.signals) ? c.signals : []);
  return c?.verdict === 'removed' && signals.size >= MIN_REMOVAL_SIGNALS && REMOVAL_SIGNALS.every((s) => signals.has(s));
};

/** The checks since the last one that was not clean: the case's current clean run, oldest first. Empty if the latest check was not clean. */
const cleanRun = (checks) => {
  const run = [];
  for (const c of bySeq(checks).reverse()) {
    if (!isClean(c)) break;
    run.unshift(c);
  }
  return run;
};

// A case in one of these states is being worked on again, so a listed re-check reads "re-filing".
const REFILING = ['still_listed', 'submitting', 'awaiting_email', 'submitted'];

/**
 * 'verified_clean' only if the case state is removed (or being re-checked) AND the latest check is clean. 'relisted' if the latest check found the listing and an
 * earlier check had found it gone. Everything else is 'unconfirmed'. Never a bare "removed".
 */
export function receiptStatus(caseRow, checks) {
  const last = lastOf(checks);
  if (!last) return 'unconfirmed';
  if (isClean(last)) return ['removed', 'recheck_due'].includes(caseRow.state) ? 'verified_clean' : 'unconfirmed';
  if (last.verdict === 'listed' && checks.some(isClean)) return 'relisted';
  return 'unconfirmed';
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** '2026-11-14T06:00:00.000Z' -> '14 Nov 2026' (UTC). Anything else is not a date. */
export function formatDate(iso) {
  const d = new Date(iso);
  return typeof iso === 'string' && !Number.isNaN(d.getTime()) ? `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` : null;
}

/** The one line a receipt leads with. */
export function headlineFor(status, dates, caseRow) {
  const next = dates.next_check ? `next check ${formatDate(dates.next_check)}` : 'no further check scheduled';
  if (status === 'verified_clean') return `removed on ${formatDate(dates.first_clean_on)} · last verified clean ${formatDate(dates.last_verified_clean)} · ${next}`;
  if (status === 'relisted') return REFILING.includes(caseRow.state) ? 're-listed — re-filing' : 're-listed — a person is handling it';
  return `unconfirmed · ${next}`;
}

function statementFor(status, caseRow, last) {
  if (status === 'verified_clean') return 'At the last check, two independent signals, the listing page and the broker search, both found this listing gone. This is a dated finding, not a permanent one: we check again.';
  if (status === 'relisted') return 'The listing was gone at an earlier check and has been found again. We are filing the request again.';
  if (last?.verdict === 'listed') return 'Unconfirmed. The listing was still found at the last check.';
  if (last?.verdict === 'unknown') return 'Unconfirmed. At the last check we could not get two independent signals that agree.';
  if (caseRow.state === 'submitted') return 'Unconfirmed. The request has been submitted and has not been re-checked yet.';
  return 'Unconfirmed. The request is still in progress.';
}

/**
 * @param {{ caseRow: object, checks: object[], evidence: object[] }} input
 *  caseRow:  { case_id, broker_name, listing_url, recipe_id, recipe_version, state, submitted_at }
 *  checks:   [{ check_index, checked_at, verdict, signals }]   one per completed check, from the event log (verdict: listed | removed | unknown)
 *  evidence: removal_evidence-shaped rows (see evidence.js)
 */
export function buildReceipt({ caseRow, checks, evidence }) {
  const sortedChecks = [...checks].sort((a, b) => a.check_index - b.check_index);
  const last = lastOf(sortedChecks);
  const status = receiptStatus(caseRow, sortedChecks);
  const done = sortedChecks.length;
  const run = status === 'verified_clean' ? cleanRun(sortedChecks) : [];
  const closed = caseRow.is_open === false;
  // next check: the stored schedule if the case has one, else the next slot after the last check. A closed case has none.
  const scheduled = !closed && caseRow.submitted_at ? [last ? nextCheckAfter(caseRow.submitted_at, done, last.checked_at) : nextCheckAt(caseRow.submitted_at, 0)] : [];
  const nextCheck = closed ? null : str(caseRow.next_check_at) ?? scheduled[0] ?? null;
  const dates = { first_clean_on: str(run[0]?.checked_at), last_verified_clean: str(run.at(-1)?.checked_at), next_check: nextCheck };
  return {
    schema: RECEIPT_SCHEMA,
    case_id: str(caseRow.case_id),
    broker: str(caseRow.broker_name),
    listing_url: str(caseRow.listing_url),
    status, // 'verified_clean' | 'relisted' | 'unconfirmed'
    headline: headlineFor(status, dates, caseRow),
    dates, // first_clean_on, last_verified_clean, next_check: ISO strings or null
    state: str(caseRow.state), // the case state as stored, e.g. submitted, recheck_due, still_listed
    statement: statementFor(status, caseRow, last),
    method: {
      description: 'An automated opt-out request to the broker, then independent re-checks of the listing.',
      recipe_id: str(caseRow.recipe_id),
      recipe_version: str(caseRow.recipe_version === undefined || caseRow.recipe_version === null ? null : String(caseRow.recipe_version)),
      submitted_at: str(caseRow.submitted_at),
    },
    checks: sortedChecks.map((c) => ({
      check_index: int(c.check_index),
      checked_at: str(c.checked_at),
      verdict: str(c.verdict),
      signals: Array.isArray(c.signals) ? [...c.signals].map(String).sort() : [],
    })),
    recheck_dates: {
      done: sortedChecks.map((c) => str(c.checked_at)),
      scheduled,
    },
    evidence: [...evidence]
      .sort((a, b) => a.check_index - b.check_index || String(a.phase).localeCompare(String(b.phase)) || String(a.artifact).localeCompare(String(b.artifact)))
      .map((e) => ({
        check_index: int(e.check_index),
        phase: str(e.phase), // 'before' (taken before the request) or 'after' (taken at a re-check)
        artifact: str(e.artifact), // 'screenshot' or 'html'
        captured_at: str(e.captured_at),
        sha256: str(e.sha256),
        http_status: int(e.http_status),
        stored: Boolean(e.r2_key),
        r2_key: str(e.r2_key),
        missing_reason: str(e.missing_reason),
      })),
  };
}

export const signReceipt = (receipt, key, opts = {}) => signReport(receipt, key, opts);

/** signature_valid says the bytes are intact; issuer_key_trusted says the key is one we published. Both are reported, neither implies the other. */
export const verifyReceipt = (signed, trustedPublicKeys = []) => verifySignedReport(signed, trustedPublicKeys);

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const or = (v, d = 'not available') => (v === null || v === undefined || v === '' ? d : esc(v));

export function renderReceiptHtml(signed, verification) {
  const r = signed?.report ?? {};
  const sig = signed?.signature ?? {};
  const ok = Boolean(verification?.signature_valid);
  const trusted = Boolean(verification?.issuer_key_trusted);
  const evRows = (r.evidence ?? [])
    .map(
      (e) => `<tr><td>${or(e.check_index)}</td><td>${or(e.phase)}</td><td>${or(e.artifact)}</td><td>${or(e.captured_at)}</td><td>${or(e.http_status, 'n/a')}</td><td><code>${or(e.sha256, 'none')}</code></td><td>${e.stored ? 'stored' : `not stored (${or(e.missing_reason, 'unknown reason')})`}</td></tr>`,
    )
    .join('');
  const checks = (r.checks ?? []).map((c) => `<li>Check ${or(c.check_index)}: ${or(c.checked_at)}, result ${or(c.verdict)}${c.signals?.length ? ` (signals: ${esc(c.signals.join(', '))})` : ''}</li>`).join('') || '<li>No re-check has run yet.</li>';
  const scheduled = (r.recheck_dates?.scheduled ?? []).map((d) => `<li>${or(d)}</li>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Opt-out receipt</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:52rem;margin:0 auto;padding:16px;color:#111;background:#fff}table{border-collapse:collapse;width:100%;font-size:14px}td,th{border:1px solid #ccc;padding:4px 6px;text-align:left;vertical-align:top;word-break:break-all}.status{font-size:1.4rem;font-weight:700}.warn{color:#8a1c1c}@media(prefers-color-scheme:dark){body{background:#111;color:#eee}td,th{border-color:#555}.warn{color:#ff9b9b}}</style></head><body>
<h1>Opt-out receipt</h1>
<p class="status">${or(r.headline)}</p>
<p>${or(r.statement)}</p>
<p class="${ok ? '' : 'warn'}">Signature: ${ok ? 'intact' : 'does not match this receipt, do not rely on it'}${ok && !trusted ? ' (signed with a key we have not published)' : ''}.</p>
<h2>Listing</h2><p>Broker: ${or(r.broker)}<br>Listing URL: ${or(r.listing_url)}<br>Case: ${or(r.case_id)}</p>
<h2>Method</h2><p>${or(r.method?.description)}<br>Recipe: ${or(r.method?.recipe_id)} version ${or(r.method?.recipe_version)}<br>Request submitted: ${or(r.method?.submitted_at)}</p>
<h2>Checks</h2><ul>${checks}</ul>
${scheduled ? `<h2>Next re-checks</h2><ul>${scheduled}</ul>` : ''}
<h2>Evidence (before and after)</h2>
<table><thead><tr><th>Check</th><th>Before/after</th><th>Item</th><th>Captured</th><th>HTTP</th><th>SHA-256</th><th>Copy</th></tr></thead><tbody>${evRows || '<tr><td colspan="7">No evidence recorded.</td></tr>'}</tbody></table>
<h2>Signature</h2><p>Issuer ${or(sig.issuer)}, signed ${or(sig.signed_at)}, key ${or(sig.key_id)}.</p>
</body></html>`;
}

/**
 * Read-only page handler. NOT mounted on any route. `loadSigned(request)` returns the signed receipt for this request, or null. It is injected because no
 * store exists yet (MPC-11667); whoever mounts this must give it an unguessable per-receipt token, since the page shows a listing URL.
 */
export async function handleReceiptRequest(request, { loadSigned, trustedPublicKeys = [] }) {
  const headers = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" };
  if (request.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: { ...headers, allow: 'GET' } });
  const signed = await loadSigned(request);
  if (!signed) return new Response('Not found', { status: 404, headers });
  const verification = await verifyReceipt(signed, trustedPublicKeys);
  return new Response(renderReceiptHtml(signed, verification), { status: 200, headers });
}
