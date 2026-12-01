// MPC-11666 follow-up (requirement from MPC-11667): evidence objects in R2 must not outlive their case.
// removal_evidence ROWS go with their case (foreign key cascade, user erasure, account deletion), but the R2 object they point at is not touched by the database. Two tools:
//   deleteCaseEvidence()  delete every object of ONE case (call it from whatever deletes a case, before the row is gone).
//   reconcileEvidence()   the safety net: list the bucket, find objects whose case no longer exists, delete them. Dry run unless told to apply.
// Keys are removal/<case_id>/<NNN>-<phase>-<artifact>.<ext> (lib/evidence.js evidenceKey). Everything here is bounded and fails closed: a bad id, a failed lookup or a result that
// looks like a mass deletion deletes NOTHING. Results are counts only (no case ids, no keys), which is also all that is ever logged.
import { removalDb } from './db.js';
import { removalEnabled } from './flag.js';

export const EVIDENCE_PREFIX = 'removal/';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const enc = encodeURIComponent;

const hasBucket = (b) => b && typeof b.list === 'function' && typeof b.delete === 'function';
export const isCaseId = (v) => typeof v === 'string' && UUID.test(v);

/** The case id a key belongs to, or null when the key is not one of ours (such an object is never deleted by the reconciler). */
export function caseIdFromKey(key) {
  const m = /^removal\/([0-9a-f-]{36})\/[^/]+$/.exec(String(key));
  return m && isCaseId(m[1]) ? m[1] : null;
}

/** Delete every object under removal/<caseId>/. Throws on a bad id: an empty or short id would widen the prefix to other cases. */
export async function deleteCaseEvidence({ bucket, caseId, pageSize = 1000, maxRounds = 100 }) {
  if (!hasBucket(bucket)) throw new Error('evidence_cleanup: no bucket');
  if (!isCaseId(caseId)) throw new Error('evidence_cleanup: bad case id');
  const prefix = `${EVIDENCE_PREFIX}${caseId}/`;
  let deleted = 0;
  for (let round = 0; round < maxRounds; round += 1) {
    const page = await bucket.list({ prefix, limit: pageSize });
    const keys = (page?.objects ?? []).map((o) => o.key).filter((k) => typeof k === 'string' && k.startsWith(prefix));
    if (keys.length === 0) return { deleted };
    await bucket.delete(keys);
    deleted += keys.length;
  }
  throw new Error('evidence_cleanup: did not converge'); // the delete is not taking effect; stop rather than loop
}

/**
 * @param {{ bucket, caseIdsPresent: (ids: string[]) => Promise<string[]|Set<string>>, apply?: boolean, maxScan?: number, maxDeletes?: number,
 *           minAgeMs?: number, now?: number, lookupChunk?: number }} a
 * `caseIdsPresent` returns which of the given case ids still exist in removal_tasks. It must THROW on any error (an empty answer is taken as "none exist").
 */
export async function reconcileEvidence({ bucket, caseIdsPresent, apply = false, maxScan = 5000, maxDeletes = 500, minAgeMs = 3600000, now = Date.now(), lookupChunk = 100 }) {
  if (!hasBucket(bucket)) throw new Error('evidence_cleanup: no bucket');
  const out = { ok: true, apply: apply === true, scanned: 0, unparsed: 0, too_new: 0, case_ids: 0, orphan_cases: 0, orphan_objects: 0, deleted: 0, refused: null };

  // 1. list (bounded)
  const byCase = new Map(); // caseId -> keys
  let cursor;
  for (let guard = 0; guard < 1000 && out.scanned < maxScan; guard += 1) {
    const page = await bucket.list({ prefix: EVIDENCE_PREFIX, cursor, limit: 1000 });
    for (const o of page?.objects ?? []) {
      out.scanned += 1;
      const id = caseIdFromKey(o.key);
      if (!id) { out.unparsed += 1; continue; }
      const uploaded = o.uploaded instanceof Date ? o.uploaded.getTime() : Number(o.uploaded);
      if (!Number.isFinite(uploaded) || now - uploaded < minAgeMs) { out.too_new += 1; continue; } // unknown or recent: leave it
      if (!byCase.has(id)) byCase.set(id, []);
      byCase.get(id).push(o.key);
    }
    if (!page?.truncated) break;
    cursor = page.cursor;
  }
  out.case_ids = byCase.size;
  if (byCase.size === 0) return out;

  // 2. which cases still exist (any failure aborts: nothing is deleted)
  const ids = [...byCase.keys()];
  const present = new Set();
  try {
    for (let i = 0; i < ids.length; i += lookupChunk) {
      for (const p of await caseIdsPresent(ids.slice(i, i + lookupChunk))) present.add(p);
    }
  } catch {
    return { ...out, ok: false, refused: 'lookup_failed' };
  }
  const orphans = ids.filter((id) => !present.has(id));
  out.orphan_cases = orphans.length;
  out.orphan_objects = orphans.reduce((n, id) => n + byCase.get(id).length, 0);

  // 3. a lookup that "worked" but returned almost nothing looks exactly like a mass deletion: refuse it
  if (ids.length >= 5 && orphans.length / ids.length > 0.5) return { ...out, refused: 'too_many_orphans' };
  if (!out.apply || orphans.length === 0) return out;

  // 4. delete, capped
  for (const id of orphans) {
    const keys = byCase.get(id);
    if (out.deleted + keys.length > maxDeletes) { out.refused = out.refused ?? 'delete_cap_reached'; break; }
    await bucket.delete(keys);
    out.deleted += keys.length;
  }
  return out;
}

/** The cron step: counts only, never throws. A dry run unless env.EVIDENCE_CLEANUP_APPLY is exactly "true". Needs the EVIDENCE binding and the database; otherwise it does nothing. */
export async function runEvidenceCleanup(env, { now = Date.now(), fetchImpl } = {}) {
  if (!removalEnabled(env) || !hasBucket(env?.EVIDENCE) || !env?.SUPABASE_URL || !env?.SUPABASE_SERVICE_ROLE_KEY) return null;
  const { call } = removalDb(env, fetchImpl);
  const caseIdsPresent = async (ids) => {
    const rows = await call('removal_tasks', 'GET', `case_id=in.(${ids.map(enc).join(',')})&select=case_id`);
    if (!Array.isArray(rows)) throw new Error('bad_lookup');
    return rows.map((r) => r.case_id);
  };
  try {
    return await reconcileEvidence({ bucket: env.EVIDENCE, caseIdsPresent, apply: env.EVIDENCE_CLEANUP_APPLY === 'true', now });
  } catch {
    return { ok: false, refused: 'error' };
  }
}
