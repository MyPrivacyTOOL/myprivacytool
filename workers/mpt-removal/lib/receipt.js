// MPC-11671 (F4): the receipt for one case. A JSON document signed with the EXISTING scheme (shared/signed-report/signing.ts: Ed25519 over the
// canonical form of { issuer, signed_at, report }); this file adds no signing code. Every evidence hash sits inside `report`, so changing one hash,
// the status or a date breaks the signature.
//
// Wording rule: only a case whose latest check named BOTH removal signals prints status 'removed'. Every other case prints 'unconfirmed' and the
// text never uses that word. The stored state alone is not trusted for it: see receiptStatus().

import { signReport, verifySignedReport } from '../../../shared/signed-report/signing.ts';
import { recheckDates } from './schedule.js';
import { isBillableCheck } from './state.js';
import { rowToEvent, rowToEvidence } from './rows.js';
import { RECIPES } from '../recipes/index.js';

export const RECEIPT_SCHEMA = 'mpt.removal-receipt/1';

const str = (v) => (typeof v === 'string' && v !== '' ? v : null);
const int = (v) => (Number.isInteger(v) ? v : null);
const lastOf = (checks) => [...checks].sort((a, b) => a.check_index - b.check_index).at(-1) ?? null;

/**
 * 'removed' only if the case state is removed AND the latest check's verdict is removed with every removal signal named. 're_listed' when a check once found it gone
 * (two signals) and the latest check finds it listed again (decision 7: a re-check may flip removed to re-listed). Everything else is 'unconfirmed'.
 */
export function receiptStatus(caseRow, checks) {
  const last = lastOf(checks);
  if (caseRow.state === 'removed' && isBillableCheck(last)) return 'removed';
  if (last?.verdict === 'listed' && checks.some(isBillableCheck)) return 're_listed';
  return 'unconfirmed';
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** '14 Nov 2026', in UTC, or null. */
export function receiptDate(iso) {
  if (typeof iso !== 'string' || iso === '') return null; // new Date(null) is 1 Jan 1970: never print that
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

// Wording rule (decision 7, 2.3): removal is never claimed as a permanent property. A removed receipt reads
//   Removed on 14 Nov 2026 · last verified clean 26 Nov 2026 · next check 26 Dec 2026
// and a re-check that finds the listing back flips it to "Re-listed, re-filing". `removed_on` is the first check that found it gone on two signals.
function statementFor(status, caseRow, last, dates) {
  const removedOn = receiptDate(dates.first_clean);
  const clean = receiptDate(dates.last_verified_clean);
  const next = receiptDate(dates.next_check) ?? 'not scheduled';
  if (status === 'removed') return `Removed on ${removedOn} · last verified clean ${clean} · next check ${next}`;
  if (status === 're_listed') return `Re-listed, re-filing. Removed on ${removedOn}, last verified clean ${clean}; the latest check found the listing again.`;
  const earlier = removedOn ? ` Removed on ${removedOn}, last verified clean ${clean}.` : '';
  if (last?.verdict === 'listed') return 'Unconfirmed. The listing was still found at the last check.';
  if (last?.verdict === 'unknown') return `Unconfirmed.${earlier} At the last check we could not get two independent signals that agree.`;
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
  const scheduled = caseRow.submitted_at ? recheckDates(caseRow.submitted_at, done + 1).slice(done) : []; // a removed case is re-checked too
  const clean = sortedChecks.filter(isBillableCheck);
  const dates = { first_clean: str(clean[0]?.checked_at), last_verified_clean: str(clean.at(-1)?.checked_at), next_check: scheduled[0] ?? null };
  return {
    schema: RECEIPT_SCHEMA,
    case_id: str(caseRow.case_id),
    broker: str(caseRow.broker_name),
    listing_url: str(caseRow.listing_url),
    status, // 'removed' | 're_listed' | 'unconfirmed'
    state: str(caseRow.state), // the case state as stored, e.g. submitted, recheck_due, still_listed
    statement: statementFor(status, caseRow, last, dates),
    dates, // the three dates a removed receipt prints: first_clean (first two-signal check), last_verified_clean, next_check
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

export class ReceiptRebuildError extends Error {
  constructor(code) {
    super(code);
    this.name = 'ReceiptRebuildError';
    this.code = code;
  }
}

/**
 * Everything buildReceipt() needs, from `removal_events` rows and `removal_evidence` rows ONLY (no removal_tasks row, no run state):
 *   case_id, recipe_id, recipe_version, state (the last event's to_state), submitted_at (the `submitted` event's time), checks (the events that carry a check_index)
 *   evidence  = the rows the events name in evidence_ids, and nothing else (a row no event names is an orphan of a crash between evidence and event)
 *   listing_url = the source_url of the latest named evidence row that has one;  broker = the recipe's name (code, by recipe_id)
 * Refuses, rather than guessing, when the two tables do not line up: no events, a mixed case, or an event naming evidence that is not there (ReceiptRebuildError).
 * The evidence table is service_role-writable and the log is append-only, so the receipt's own signature is what pins the hashes once issued.
 */
export function receiptInputFromRows(eventRows, evidenceRows, { recipes = RECIPES } = {}) {
  const events = [...eventRows].map(rowToEvent).sort((a, b) => String(a.checked_at).localeCompare(String(b.checked_at)) || (a.check_index ?? -1) - (b.check_index ?? -1));
  if (!events.length) throw new ReceiptRebuildError('no_events');
  const caseId = events[0].case_id;
  const rows = [...evidenceRows].map(rowToEvidence);
  if (events.some((e) => e.case_id !== caseId) || rows.some((r) => r.case_id !== caseId)) throw new ReceiptRebuildError('mixed_cases');
  const byId = new Map(rows.map((r) => [r.id, r]));
  const named = new Map();
  for (const e of events) {
    for (const id of e.evidence_ids) {
      const row = byId.get(id);
      if (!row) throw new ReceiptRebuildError('evidence_missing');
      named.set(id, row);
    }
  }
  const evidence = [...named.values()];
  const last = events.at(-1);
  const withRecipe = [...events].reverse().find((e) => e.recipe_id);
  const submitted = events.filter((e) => e.to_state === 'submitted').map((e) => e.checked_at);
  const withUrl = [...evidence].sort((a, b) => String(a.captured_at).localeCompare(String(b.captured_at))).filter((r) => r.source_url).at(-1);
  return {
    caseRow: {
      case_id: caseId,
      broker_name: withRecipe ? recipes[withRecipe.recipe_id]?.name ?? null : null,
      listing_url: withUrl?.source_url ?? null,
      recipe_id: withRecipe?.recipe_id ?? null,
      recipe_version: withRecipe?.recipe_version ?? null,
      state: last.to_state,
      submitted_at: submitted.length ? submitted[0] : null,
    },
    checks: events.filter((e) => Number.isInteger(e.check_index)).map((e) => ({ check_index: e.check_index, checked_at: e.checked_at, verdict: e.verdict, signals: e.signals })),
    evidence,
  };
}

export const buildReceiptFromRows = (eventRows, evidenceRows, opts) => buildReceipt(receiptInputFromRows(eventRows, evidenceRows, opts));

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
<p class="status">${or(r.statement)}</p>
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
