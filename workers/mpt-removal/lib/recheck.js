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
//   storeEvidence(row)      -> insert-or-ignore on (case_id, check_index, phase, artifact)
//   evidenceBucket          -> the EVIDENCE R2 binding, or null before MPC-11666
//   recordEvent(event)      -> { inserted, event }   insert-or-ignore; returns the stored event either way
//   updateCase(caseId, patch)
// Decision 7 (MPC-11667c): removed and still_listed are workflow states, not closure. A removed case is re-checked at next_check_at (T+30, then monthly); a case
// found listed is re-filed (submitting) at most MAX_ATTEMPTS times and then goes to a person; an inconclusive check keeps the case in recheck_due with attempts + 1
// and the third one hands it to a person (lib/lifecycle.js). This run never closes a case and never writes is_open: closing is lib/closure.js, a separate act.
// Against the real tables (MPC-11667 + migration 20261129060000), lib/rows.js does the mapping: the event key is the unique (case_id, check_index) on
// removal_events, evidence is unique on (case_id, check_index, phase, kind), and a case's submitted_at and checks_done are derived from removal_events
// (rowToCase), not stored columns, so updateCase writes only state, next_check_at, attempts and last_error (casePatchToRow).
//   health?                 -> { load(), save(state) }  optional: autoDisable state. A disabled recipe version is skipped, and every outcome is recorded.
// }
// recipes defaults to the registered ones.

import { runVerify } from './recipe.js';
import { afterCheck, MAX_ATTEMPTS } from './lifecycle.js';
import { nextCheckAfter } from './schedule.js';
import { storeEvidence } from './evidence.js';
import { isDisabled, recordOutcome } from './autoDisable.js';
import { RECIPES } from '../recipes/index.js';

/**
 * Cases this run picks up when next_check_at has passed. 'submitted' is where a case enters (T+14). 'recheck_due' is a check that could not tell, tried again on the
 * next slot. 'removed' is the monthly look at a case that was removed (T+30, then monthly): removal is not permanent, so it is checked again.
 * 'still_listed' is NOT here: it is re-filed (submitting), not re-checked.
 */
export const RECHECKABLE_STATES = Object.freeze(['submitted', 'recheck_due', 'removed']);

export { MAX_ATTEMPTS };
export const checkEventKey = (caseId, checkIndex) => `${caseId}:check:${checkIndex}`;

/**
 * What one check SAW, for the event row: removed | still_listed | recheck_due. `result` is runVerify()'s answer { verdict, signals }.
 *   removed -> 'removed'      only through assertTransition, which throws removed_without_evidence unless the result names two distinct signals
 *                              (page_content AND search_result). runVerify() has already refused a 'removed' verdict from a recipe that declares fewer.
 *   listed  -> 'still_listed'
 *   unknown -> 'recheck_due'  one signal, a wall, a failed search: we do not know. It is never 'removed'.
 * Where the case GOES next (a re-filing, a person) is afterCheck() in lib/lifecycle.js, which needs the attempts counter.
 */
export function applyVerdict(fromState, result) {
  return afterCheck({ state: fromState, attempts: 0 }, result).observed;
}

// The case's next state, attempts and schedule from the stored event. Derived the same way on a resume, so a lost update is re-applied identically.
const patchFor = (c, event) => {
  const next = afterCheck(c, { verdict: event.verdict, signals: event.signals });
  return {
    state: next.state,
    attempts: next.attempts,
    checks_done: event.check_index,
    last_checked_at: event.checked_at,
    // removed and recheck_due keep their slot (T+30, then monthly). A re-filing is due now. A case handed to a person has no schedule: a person moves it.
    next_check_at: next.state === 'submitting' ? event.checked_at : next.state === 'human_required' ? null : nextCheckAfter(c.submitted_at, event.check_index, event.checked_at),
    last_error: null,
  };
};

export async function runDueRechecks({ now = new Date(), ports, recipes = RECIPES, limit = 20 }) {
  const nowIso = now.toISOString();
  const due = await ports.listDue(nowIso, limit);
  const summary = { examined: due.length, checked: 0, resumed: 0, skipped_disabled: 0, skipped_closed: 0, errors: 0, alerts: [], results: [] };
  for (const c of due) {
    const checkIndex = (c.checks_done ?? 0) + 1;
    const eventKey = checkEventKey(c.case_id, checkIndex);
    try {
      // A closed case is not ours to check (belt and braces: listDue should not return it).
      if (c.is_open === false) {
        summary.skipped_closed++;
        summary.results.push({ case_id: c.case_id, check_index: checkIndex, skipped: 'case_closed' });
        continue;
      }
      if (!c.submitted_at) throw Object.assign(new Error('no_submitted_at'), { code: 'no_submitted_at' }); // the schedule has nothing to count from
      // checks_done may be DERIVED from the event log (the tables have no such column), so an event whose case update was lost already counts as done.
      // It is unapplied when the case is still due as of that event's own time: an applied case always has a next slot strictly after its last check.
      if ((c.checks_done ?? 0) > 0) {
        const latest = await ports.findEvent(checkEventKey(c.case_id, c.checks_done));
        if (latest && c.next_check_at && c.next_check_at <= latest.checked_at) {
          await ports.updateCase(c.case_id, patchFor(c, latest));
          summary.resumed++;
          summary.results.push({ case_id: c.case_id, check_index: latest.check_index, to_state: patchFor(c, latest).state, resumed: true });
          continue;
        }
      }
      // A previous run already wrote this check's event (crash before updateCase, with a stored counter): do not verify again, just finish moving the case.
      const existing = await ports.findEvent(eventKey);
      if (existing) {
        await ports.updateCase(c.case_id, patchFor(c, existing));
        summary.resumed++;
        summary.results.push({ case_id: c.case_id, check_index: checkIndex, to_state: patchFor(c, existing).state, resumed: true });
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
      const { page, person, artifacts } = await ports.fetchPage(c);
      const result = await runVerify(recipe, page, person);
      const observed = applyVerdict(c.state, result); // throws removed_without_evidence before anything is written
      for (const a of artifacts ?? []) {
        // Evidence first, so an event never points at evidence that was not written.
        await ports.storeEvidence(await storeEvidence({ bucket: ports.evidenceBucket, caseId: c.case_id, checkIndex, phase: a.phase ?? 'after', artifact: a.artifact, bytes: a.bytes, httpStatus: a.httpStatus, capturedAt: nowIso }));
      }
      const { inserted, event } = await ports.recordEvent({
        event_key: eventKey,
        case_id: c.case_id,
        check_index: checkIndex,
        checked_at: nowIso,
        recipe_id: result.recipeId,
        recipe_version: result.recipeVersion,
        from_state: c.state,
        to_state: observed,
        verdict: result.verdict,
        signals: result.signals,
      });
      if (inserted && ports.health) {
        const rec = recordOutcome(healthState, { recipeId: result.recipeId, version: result.recipeVersion, outcome: result.outcome });
        await ports.health.save(rec.state);
        if (rec.alert) summary.alerts.push(rec.alert);
      }
      const patch = patchFor(c, event);
      await ports.updateCase(c.case_id, patch);
      summary.checked++;
      summary.results.push({ case_id: c.case_id, check_index: checkIndex, to_state: patch.state, observed: event.to_state, verdict: event.verdict, resumed: false });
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
