// MPC-11671 (F4): the re-check run, built on the MPC-11668 engine. It picks the cases that are due, runs the recipe's verify() through
// runVerify() (so the two-signal rule is the recipe contract's, not a second copy of it), moves the case with assertTransition(), stores
// evidence, and records ONE event per case per check. A re-run in the same window, or after a crash half way through a case, never writes a
// second event for the same check.
//
// Logic only. The database, R2 and the browser layer are PORTS the caller passes in; none exist yet (MPC-11667 migration, MPC-11666 R2 and queue).
// Nothing here is wired to a cron, queue or route, and index.js stays inert.
//
// ports = {
//   listDue(nowIso, limit)  -> cases with state in RECHECKABLE_STATES and next_check_at <= nowIso, oldest first.
//                              case = { case_id, state, recipe_id, submitted_at, checks_done }
//   fetchPage(case)         -> { page, person, artifacts: [{ phase, artifact, bytes, httpStatus }] }   page/person are runVerify's inputs
//   findEvent(eventKey)     -> the stored event or null
//   storeEvidence(row)      -> insert-or-ignore on (case_id, check_index, phase, artifact). row.id is deterministic (evidence.js), so the event's evidence_ids stay true on a re-run
//   evidenceBucket          -> the EVIDENCE R2 binding, or null before MPC-11666
//   recordEvent(event)      -> { inserted, event }   insert-or-ignore; returns the stored event either way
//   updateCase(caseId, patch)
// Against the real tables (MPC-11667 + migration 20261129060000), lib/rows.js does the mapping: the event key is the unique (case_id, check_index) on
// removal_events, evidence is unique on (case_id, check_index, phase, kind), and a case's submitted_at and checks_done are derived from removal_events
// (rowToCase), not stored columns, so updateCase writes only state, next_check_at and last_error (casePatchToRow).
//   health?                 -> { load(), save(state) }  optional: autoDisable state. A disabled recipe version is skipped, and every outcome is recorded.
// }
// recipes defaults to the registered ones.

import { runVerify } from './recipe.js';
import { assertTransition, MAX_INCONCLUSIVE_CHECKS, MAX_RESUBMITS } from './state.js';
import { nextCheckAfter } from './schedule.js';
import { storeEvidence } from './evidence.js';
import { isDisabled, recordOutcome } from './autoDisable.js';
import { RECIPES } from '../recipes/index.js';
import { removalEnabled } from './flag.js';

/**
 * 'submitted' is where a case enters. 'recheck_due' (the last check could not tell) and 'still_listed' are checked again on schedule, otherwise the
 * T+30 and monthly checks would never run for a case that did not end 'removed' at T+14. A 'removed' case IS re-checked (T+30, then monthly): decision 7,
 * approved 2026-11-29, "state is not closure". blocked and human_required are NOT here: they move only on an explicit human action, never the scheduler.
 */
export const RECHECKABLE_STATES = Object.freeze(['submitted', 'recheck_due', 'still_listed', 'removed']);

export const checkEventKey = (caseId, checkIndex) => `${caseId}:check:${checkIndex}`;

/**
 * The entry point a scheduled handler will call: does nothing unless env.REMOVAL_ENABLED is the exact string "true" (see flag.js). Default off.
 * Nothing calls it yet: index.js stays inert.
 */
export async function runDueRechecksIfEnabled(env, opts) {
  if (!removalEnabled(env)) return { disabled: true, examined: 0, checked: 0, resumed: 0, skipped_disabled: 0, errors: 0, alerts: [], results: [] };
  return runDueRechecks(opts);
}

/**
 * The explicit two-signal gate for a re-check. `result` is runVerify()'s answer { verdict, signals }.
 *   removed -> 'removed'      only through assertTransition, which throws removed_without_evidence unless the result names two distinct signals
 *                              (page_content AND search_result). runVerify() has already refused a 'removed' verdict from a recipe that declares fewer.
 *   listed  -> 'still_listed'
 *   unknown -> 'recheck_due'  one signal, a wall, a failed search: we do not know, so the case stays due. It is never 'removed'.
 * A case in 'submitted' or 'still_listed' goes through 'recheck_due' first, as the state table requires.
 */
export function applyVerdict(fromState, result) {
  if (fromState !== 'recheck_due') assertTransition(fromState, 'recheck_due');
  if (result.verdict === 'removed') return assertTransition('recheck_due', 'removed', { evidence: { signals: result.signals } });
  if (result.verdict === 'listed') return assertTransition('recheck_due', 'still_listed');
  return 'recheck_due';
}

/**
 * What the case does after a check (decision 7, 2.2), on top of the two-signal gate in applyVerdict():
 *   removed    -> removed, resubmit count and inconclusive streak reset
 *   listed     -> still_listed (the engine resubmits), attempts + 1; the fourth failure (three resubmits used) -> human_required
 *   unknown    -> stays recheck_due; the third inconclusive check in a row -> human_required. Never removed, never an endless loop.
 * `attempts` counts resubmits (a real column); the inconclusive streak is derived from the event log (rows.js unknownStreak), so the two cannot be confused.
 */
export function decideNext(c, result) {
  const gate = applyVerdict(c.state, result);
  const attempts = c.attempts ?? 0;
  const streak = c.unknown_streak ?? 0;
  if (gate === 'removed') return { to_state: 'removed', attempts: 0, unknown_streak: 0 };
  if (gate === 'still_listed') {
    const n = attempts + 1;
    if (n > MAX_RESUBMITS) return { to_state: assertTransition('recheck_due', 'human_required'), attempts: n, unknown_streak: 0 };
    return { to_state: 'still_listed', attempts: n, unknown_streak: 0 };
  }
  const s = streak + 1;
  if (s >= MAX_INCONCLUSIVE_CHECKS) return { to_state: assertTransition('recheck_due', 'human_required'), attempts, unknown_streak: s };
  return { to_state: 'recheck_due', attempts, unknown_streak: s };
}

// Recomputed from the stored EVENT and the case as it was before the check, so a resumed run (the case update was lost) applies exactly what the first run would have.
const patchFor = (c, event) => {
  const attempts = c.attempts ?? 0;
  const streak = c.unknown_streak ?? 0;
  return {
    state: event.to_state,
    checks_done: event.check_index,
    last_checked_at: event.checked_at,
    attempts: event.verdict === 'removed' ? 0 : event.verdict === 'listed' ? attempts + 1 : attempts,
    unknown_streak: event.verdict === 'unknown' ? streak + 1 : 0,
    // A case handed to a person is not scheduled again; every other case, removed ones included, is checked again on the next slot.
    next_check_at: event.to_state === 'human_required' ? null : nextCheckAfter(c.submitted_at, event.check_index, event.checked_at),
    last_error: null,
  };
};

export async function runDueRechecks({ now = new Date(), ports, recipes = RECIPES, limit = 20 }) {
  const nowIso = now.toISOString();
  const due = await ports.listDue(nowIso, limit);
  const summary = { examined: due.length, checked: 0, resumed: 0, skipped_disabled: 0, errors: 0, alerts: [], results: [] };
  for (const c of due) {
    const checkIndex = (c.checks_done ?? 0) + 1;
    const eventKey = checkEventKey(c.case_id, checkIndex);
    try {
      if (!c.submitted_at) throw Object.assign(new Error('no_submitted_at'), { code: 'no_submitted_at' }); // the schedule has nothing to count from
      // checks_done may be DERIVED from the event log (the tables have no such column), so an event whose case update was lost already counts as done.
      // It is unapplied when the case is still due as of that event's own time: an applied case always has a next slot strictly after its last check.
      if ((c.checks_done ?? 0) > 0) {
        const latest = await ports.findEvent(checkEventKey(c.case_id, c.checks_done));
        if (latest && c.next_check_at && c.next_check_at <= latest.checked_at) {
          await ports.updateCase(c.case_id, patchFor(c, latest));
          summary.resumed++;
          summary.results.push({ case_id: c.case_id, check_index: latest.check_index, to_state: latest.to_state, resumed: true });
          continue;
        }
      }
      // A previous run already wrote this check's event (crash before updateCase, with a stored counter): do not verify again, just finish moving the case.
      const existing = await ports.findEvent(eventKey);
      if (existing) {
        await ports.updateCase(c.case_id, patchFor(c, existing));
        summary.resumed++;
        summary.results.push({ case_id: c.case_id, check_index: checkIndex, to_state: existing.to_state, resumed: true });
        continue;
      }
      const recipe = recipes[c.recipe_id];
      if (!recipe) throw Object.assign(new Error('recipe_not_registered'), { name: 'recipe_not_registered' });
      let healthState = null;
      if (ports.health) {
        healthState = await ports.health.load();
        if (isDisabled(healthState, recipe.id, recipe.version)) {
          summary.skipped_disabled++;
          summary.results.push({ case_id: c.case_id, check_index: checkIndex, skipped: 'recipe_disabled' });
          continue;
        }
      }
      // A fetch that fails or times out is an `unknown` CHECK, not an error: it is recorded (so it counts toward auto-disable and the receipt can say so) and the case stays
      // due. It can never become `removed`: with no page, neither signal can say gone. Only the error NAME is kept, never its text.
      let fetched;
      let fetchFailure = null;
      try {
        fetched = await ports.fetchPage(c);
      } catch (e) {
        fetchFailure = String(e?.code ?? e?.name ?? 'Error');
        fetched = { page: null, person: null, artifacts: [{ phase: 'after', artifact: 'html', bytes: null, httpStatus: null }] }; // a capture_failed evidence row, so the failure is on record
      }
      const { page, person, artifacts } = fetched;
      const result = await runVerify(recipe, page, person);
      const toState = decideNext(c, result).to_state;
      const evidenceIds = [];
      for (const a of artifacts ?? []) {
        // Evidence first, so an event never points at evidence that was not written.
        const row = await storeEvidence({ bucket: ports.evidenceBucket, caseId: c.case_id, checkIndex, phase: a.phase ?? 'after', artifact: a.artifact, bytes: a.bytes, httpStatus: a.httpStatus, capturedAt: nowIso, sourceUrl: c.listing_url });
        await ports.storeEvidence(row);
        evidenceIds.push(row.id);
      }
      const { inserted, event } = await ports.recordEvent({
        event_key: eventKey,
        case_id: c.case_id,
        check_index: checkIndex,
        checked_at: nowIso,
        recipe_id: result.recipeId,
        recipe_version: result.recipeVersion,
        from_state: c.state,
        to_state: toState,
        verdict: result.verdict,
        signals: result.signals,
        evidence_ids: evidenceIds, // the rows this check was decided on: with recipe_id, enough to rebuild the receipt from events + evidence rows alone
      });
      if (inserted && ports.health) {
        const rec = recordOutcome(healthState, { recipeId: result.recipeId, version: result.recipeVersion, outcome: result.outcome });
        await ports.health.save(rec.state);
        if (rec.alert) summary.alerts.push(rec.alert);
      }
      await ports.updateCase(c.case_id, { ...patchFor(c, event), last_error: fetchFailure });
      summary.checked++;
      summary.results.push({ case_id: c.case_id, check_index: checkIndex, to_state: event.to_state, verdict: event.verdict, resumed: false, ...(fetchFailure ? { fetch_failed: fetchFailure } : {}) });
    } catch (e) {
      // verify, a transition or storage failed: nothing is recorded, the case stays due and is tried again on the next run. Only the error NAME is kept.
      const code = String(e?.code ?? e?.name ?? 'Error');
      summary.errors++;
      summary.results.push({ case_id: c.case_id, check_index: checkIndex, error: code });
      try {
        await ports.updateCase(c.case_id, { last_error: code });
      } catch {
        /* nothing more to do */
      }
    }
  }
  return summary;
}
