// MPC-11671 (F4): the receipt for one case. A JSON document signed with the EXISTING scheme (shared/signed-report/signing.ts: Ed25519 over the canonical
// form of { issuer, signed_at, report }); this file adds no signing code. Because every evidence hash sits inside `report`, changing one hash, the status
// or a date breaks the signature.
//
// Wording rule: only a case whose stored signals pass the two-signal rule prints status 'removed'. Every other case prints 'unconfirmed' and the text
// never uses the word removed. A stored state alone is not trusted for that: see receiptStatus().

import { signReport, verifySignedReport } from '../signed-report/signing.ts';
import { signalsConfirmRemoval } from './twoSignal.mjs';
import { recheckDates } from './schedule.mjs';

export const RECEIPT_SCHEMA = 'mpt.removal-receipt/1';

const str = (v) => (typeof v === 'string' && v !== '' ? v : null);
const int = (v) => (Number.isInteger(v) ? v : null);

/** 'removed' only if the case state AND the latest check's stored signals both say so. */
export function receiptStatus(caseRow, checks) {
  if (caseRow.state !== 'removed') return 'unconfirmed';
  const last = [...checks].sort((a, b) => a.check_index - b.check_index).at(-1);
  return last && signalsConfirmRemoval(last.signals) ? 'removed' : 'unconfirmed';
}

const STATEMENT = {
  removed: 'Two independent checks both found this listing gone.',
  submitted: 'Unconfirmed. The request has been submitted and has not been re-checked yet.',
  unknown: 'Unconfirmed. At the last check we could not get two independent signals that agree.',
  still_listed: 'Unconfirmed. The listing was still found at the last check.',
  other: 'Unconfirmed. The request is still in progress.',
};

/**
 * @param {{ caseRow: object, checks: object[], evidence: object[] }} input
 *  caseRow:  { case_id, broker_name, listing_url, recipe_id, recipe_version, state, submitted_at, checks_done }
 *  checks:   [{ check_index, checked_at, outcome, signals }]   one per completed check (from the event log)
 *  evidence: removal_evidence-shaped rows (see evidence.mjs)
 */
export function buildReceipt({ caseRow, checks, evidence }) {
  const status = receiptStatus(caseRow, checks);
  const sortedChecks = [...checks].sort((a, b) => a.check_index - b.check_index);
  const last = sortedChecks.at(-1) ?? null;
  const doneCount = sortedChecks.length;
  const statementKey = status === 'removed' ? 'removed' : STATEMENT[caseRow.state] && caseRow.state !== 'removed' ? caseRow.state : 'other';
  return {
    schema: RECEIPT_SCHEMA,
    case_id: str(caseRow.case_id),
    broker: str(caseRow.broker_name),
    listing_url: str(caseRow.listing_url),
    status, // 'removed' | 'unconfirmed'
    state: str(caseRow.state), // the case state as stored, e.g. submitted, unknown, still_listed
    statement: STATEMENT[statementKey],
    method: {
      description: 'An automated opt-out request to the broker, then independent re-checks of the listing.',
      recipe_id: str(caseRow.recipe_id),
      recipe_version: str(caseRow.recipe_version),
      submitted_at: str(caseRow.submitted_at),
    },
    last_signals: last ? { listing_page: str(last.signals?.listing_page), second_kind: str(last.signals?.second?.kind), second_result: str(last.signals?.second?.result) } : null,
    checks: sortedChecks.map((c) => ({ check_index: int(c.check_index), checked_at: str(c.checked_at), outcome: str(c.outcome) })),
    recheck_dates: {
      done: sortedChecks.map((c) => str(c.checked_at)),
      scheduled: caseRow.submitted_at && status !== 'removed' ? recheckDates(caseRow.submitted_at, doneCount + 1).slice(doneCount) : [],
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
  const checks = (r.checks ?? []).map((c) => `<li>Check ${or(c.check_index)}: ${or(c.checked_at)}, result ${or(c.outcome)}</li>`).join('') || '<li>No re-check has run yet.</li>';
  const scheduled = (r.recheck_dates?.scheduled ?? []).map((d) => `<li>${or(d)}</li>`).join('');
  const s = r.last_signals;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Opt-out receipt</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:52rem;margin:0 auto;padding:16px;color:#111;background:#fff}table{border-collapse:collapse;width:100%;font-size:14px}td,th{border:1px solid #ccc;padding:4px 6px;text-align:left;vertical-align:top;word-break:break-all}.status{font-size:1.4rem;font-weight:700}.warn{color:#8a1c1c}@media(prefers-color-scheme:dark){body{background:#111;color:#eee}td,th{border-color:#555}.warn{color:#ff9b9b}}</style></head><body>
<h1>Opt-out receipt</h1>
<p class="status">Status: ${esc(r.status)}</p>
<p>${or(r.statement)}</p>
<p class="${ok ? '' : 'warn'}">Signature: ${ok ? 'intact' : 'does not match this receipt, do not rely on it'}${ok && !trusted ? ' (signed with a key we have not published)' : ''}.</p>
<h2>Listing</h2><p>Broker: ${or(r.broker)}<br>Listing URL: ${or(r.listing_url)}<br>Case: ${or(r.case_id)}</p>
<h2>Method</h2><p>${or(r.method?.description)}<br>Recipe: ${or(r.method?.recipe_id)} version ${or(r.method?.recipe_version)}<br>Request submitted: ${or(r.method?.submitted_at)}</p>
<h2>Checks</h2><ul>${checks}</ul>${s ? `<p>Last check signals: listing page ${or(s.listing_page)}; second check ${or(s.second_kind, 'none')} ${or(s.second_result, '')}.</p>` : ''}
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
