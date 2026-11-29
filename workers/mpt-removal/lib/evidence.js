// MPC-11671 (F4, on the MPC-11668 engine): evidence for one check. Each artifact (screenshot, page HTML) gets one removal_evidence-shaped row with its sha256 and the http_status
// of the fetch. The bytes go to R2 (binding EVIDENCE) when it exists. If it does not (MPC-11666 not done) or the write fails, the row is STILL produced,
// with r2_key null and a reason code, so evidence is never silently dropped and the hash still proves what was seen.
// The row shape here is a proposal for MPC-11667's removal_evidence table; the column names follow its description (r2_key, sha256, captured_at).

export const EVIDENCE_REASON = Object.freeze({
  R2_NOT_PROVISIONED: 'r2_not_provisioned',
  R2_WRITE_FAILED: 'r2_write_failed',
  CAPTURE_FAILED: 'capture_failed',
});
export const EVIDENCE_PHASES = Object.freeze(['before', 'after']);
export const EVIDENCE_ARTIFACTS = Object.freeze(['screenshot', 'html']);

const EXT = { screenshot: 'png', html: 'html' };
const CONTENT_TYPE = { screenshot: 'image/png', html: 'text/html; charset=utf-8' };

export async function sha256Hex(bytes) {
  const data = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Deterministic, so a re-run of the same check overwrites the same object instead of adding a second one. */
export function evidenceKey({ caseId, checkIndex, phase, artifact }) {
  if (!EVIDENCE_PHASES.includes(phase) || !EVIDENCE_ARTIFACTS.includes(artifact)) throw new Error('evidence: unknown phase or artifact');
  return `removal/${caseId}/${String(checkIndex).padStart(3, '0')}-${phase}-${artifact}.${EXT[artifact]}`;
}

/**
 * @param {{ bucket?: { put: Function } | null, caseId: string, checkIndex: number, phase: 'before'|'after', artifact: 'screenshot'|'html',
 *           bytes?: Uint8Array|string|null, httpStatus?: number|null, capturedAt: string }} a
 * `bucket` is the EVIDENCE R2 binding, or undefined/null while MPC-11666 is not done.
 */
export async function storeEvidence(a) {
  const row = {
    case_id: a.caseId,
    check_index: a.checkIndex,
    phase: a.phase,
    artifact: a.artifact,
    sha256: null,
    http_status: Number.isInteger(a.httpStatus) ? a.httpStatus : null,
    captured_at: a.capturedAt,
    r2_key: null,
    missing_reason: null,
  };
  if (a.bytes === undefined || a.bytes === null) {
    row.missing_reason = EVIDENCE_REASON.CAPTURE_FAILED;
    return row;
  }
  row.sha256 = await sha256Hex(a.bytes);
  if (!a.bucket || typeof a.bucket.put !== 'function') {
    row.missing_reason = EVIDENCE_REASON.R2_NOT_PROVISIONED;
    return row;
  }
  const key = evidenceKey(a);
  try {
    await a.bucket.put(key, typeof a.bytes === 'string' ? new TextEncoder().encode(a.bytes) : a.bytes, { httpMetadata: { contentType: CONTENT_TYPE[a.artifact] }, customMetadata: { sha256: row.sha256 } });
    row.r2_key = key;
  } catch {
    row.missing_reason = EVIDENCE_REASON.R2_WRITE_FAILED; // never echo the storage error text into a row
  }
  return row;
}
