// MPC-11671: maps the re-check run's records to the real MPC-11667 tables (public.removal_tasks, removal_events, removal_evidence) and back. Pure.
// The run speaks in logical records (an event with a verdict and signals, evidence with a phase and artifact); the tables store them as below.
// Migration 20261129090000_mpc_11671_removal_evidence_event_keys.sql adds the columns and unique keys these rows rely on.
//
//   event   -> removal_events      verdict -> outcome, signals -> reason_code (joined with '+'), check_index, from/to state, recipe_id, recipe_version,
//                                  evidence_ids (the removal_evidence rows the check was decided on; migration 20261129100000)
//   evidence-> removal_evidence    artifact -> kind, plus id, check_index, phase, missing_reason, source_url; r2_key and sha256 may be null
//   case    <- removal_tasks       submitted_at and checks_done are NOT columns: they come from the event log (see rowToCase)
//   patch   -> removal_tasks       only state, next_check_at, last_error, attempts are columns (MPC-11670 adds listing_url and discovery_method for a found case;
//                                  MPC-11671 section 2.4 adds subject_name, subject_city, subject_email_hash, built by lib/subject.js). The closure columns are never in a patch.

export const SIGNAL_SEPARATOR = '+';

export function eventToRow(e) {
  return {
    case_id: e.case_id,
    check_index: e.check_index,
    from_state: e.from_state ?? null,
    to_state: e.to_state,
    recipe_id: e.recipe_id ?? null,
    recipe_version: Number.isInteger(e.recipe_version) ? e.recipe_version : null,
    evidence_ids: Array.isArray(e.evidence_ids) ? [...e.evidence_ids] : [],
    outcome: e.verdict ?? null, // listed | removed | unknown
    reason_code: Array.isArray(e.signals) && e.signals.length ? [...e.signals].sort().join(SIGNAL_SEPARATOR) : null,
  };
}

/** `row` is a removal_events row; created_at is when the check was recorded. */
export function rowToEvent(row) {
  return {
    event_key: `${row.case_id}:check:${row.check_index}`,
    case_id: row.case_id,
    check_index: row.check_index,
    checked_at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    recipe_id: row.recipe_id ?? null,
    recipe_version: row.recipe_version ?? null,
    evidence_ids: Array.isArray(row.evidence_ids) ? [...row.evidence_ids] : [],
    from_state: row.from_state ?? null,
    to_state: row.to_state,
    verdict: row.outcome ?? null,
    signals: row.reason_code ? row.reason_code.split(SIGNAL_SEPARATOR) : [],
  };
}

export function evidenceToRow(e) {
  return {
    id: e.id ?? null, // null: let the table generate one. storeEvidence() always sets a deterministic id.
    case_id: e.case_id,
    check_index: e.check_index,
    phase: e.phase,
    kind: e.artifact,
    r2_key: e.r2_key ?? null,
    sha256: e.sha256 ?? null,
    http_status: e.http_status ?? null,
    captured_at: e.captured_at,
    missing_reason: e.missing_reason ?? null,
    source_url: e.source_url ?? null,
  };
}

export function rowToEvidence(row) {
  return {
    id: row.id ?? null,
    case_id: row.case_id,
    check_index: row.check_index,
    phase: row.phase,
    artifact: row.kind,
    r2_key: row.r2_key ?? null,
    sha256: row.sha256 ?? null,
    http_status: row.http_status ?? null,
    captured_at: row.captured_at instanceof Date ? row.captured_at.toISOString() : row.captured_at,
    missing_reason: row.missing_reason ?? null,
    source_url: row.source_url ?? null,
  };
}

/** Trailing run of `unknown` outcomes among a case's check events, newest first. A conclusive check (listed or removed) ends it. */
export function unknownStreak(events) {
  const checks = events.filter((e) => Number.isInteger(e.check_index)).sort((a, b) => b.check_index - a.check_index);
  let n = 0;
  for (const e of checks) {
    if (e.outcome !== 'unknown') break;
    n++;
  }
  return n;
}

/** The run's `case` from a removal_tasks row plus that case's removal_events rows. */
export function rowToCase(task, events) {
  const submitted = events.filter((e) => e.to_state === 'submitted').map((e) => new Date(e.created_at).getTime());
  const checks = events.map((e) => e.check_index).filter(Number.isInteger);
  return {
    case_id: task.case_id,
    state: task.state,
    recipe_id: task.recipe_id,
    recipe_version: task.recipe_version,
    listing_url: task.listing_url,
    broker_name: task.broker_name,
    next_check_at: task.next_check_at,
    submitted_at: submitted.length ? new Date(Math.min(...submitted)).toISOString() : null,
    checks_done: checks.length ? Math.max(...checks) : 0,
    // decision 7, 2.4: what the re-check needs to recognise the person, kept on the case (null until stored). The email is a hash only.
    subject: task.subject_name || task.subject_city || task.subject_email_hash ? { full_name: task.subject_name ?? null, city: task.subject_city ?? null, email_hash: task.subject_email_hash ?? null } : null,
    attempts: Number.isInteger(task.attempts) ? task.attempts : 0, // resubmits used (decision 7: still_listed retries at most three times)
    unknown_streak: unknownStreak(events), // consecutive inconclusive checks, DERIVED from the log (decision 7: three go to human_required)
  };
}

/** The run's patch has a few fields that are derived, not stored; keep only the real removal_tasks columns. */
export function casePatchToRow(patch) {
  const out = {};
  for (const k of ['state', 'next_check_at', 'last_error', 'attempts', 'listing_url', 'discovery_method', 'subject_name', 'subject_city', 'subject_email_hash']) if (k in patch) out[k] = patch[k];
  return out;
}
