// MPC-11671 (F4): the re-check run. Picks the cases that are due, asks the recipe's verify() (through a port), applies the two-signal rule, stores
// evidence, records ONE event per case per check, and moves the case on. Idempotent: a re-run in the same window, or after a crash half way through a
// case, never writes a second event for the same check.
//
// This file holds the logic only. The Worker, the database and R2 are PORTS the caller passes in; none of them exist yet (MPC-11667, MPC-11668,
// MPC-11666). It is not wired to any cron or route.
//
// ports = {
//   listDue(nowIso, limit)  -> cases with state in RECHECKABLE_STATES and next_check_at <= nowIso, oldest first.
//                              case = { case_id, state, listing_url, recipe_id, recipe_version, submitted_at, checks_done }
//   findEvent(eventKey)     -> the stored event or null
//   verify(case)            -> the recipe's verify(): { listingPage:{result,url?}, second:{kind,result,url?}|null, artifacts:[{phase,artifact,bytes,httpStatus}] }
//   storeEvidence(row)      -> insert-or-ignore on (case_id, check_index, phase, artifact)
//   evidenceBucket          -> the EVIDENCE R2 binding, or null before MPC-11666
//   recordEvent(event)      -> { inserted: boolean, event }   insert-or-ignore on event.event_key (a UNIQUE column); returns the stored event either way
//   updateCase(caseId, patch)
// }

import { decideRemoval } from './twoSignal.mjs';
import { nextCheckAt } from './schedule.mjs';
import { storeEvidence } from './evidence.mjs';

/**
 * 'submitted' is where a case enters. 'unknown' and 'still_listed' are re-checked too: without that the T+30 and monthly checks would never run for
 * any case that did not end 'removed' at T+14. MPC-11667's state list has no 'unknown' yet; if it keeps none, change this constant, nothing else.
 */
export const RECHECKABLE_STATES = Object.freeze(['submitted', 'unknown', 'still_listed']);

export const checkEventKey = (caseId, checkIndex) => `${caseId}:check:${checkIndex}`;

const patchFor = (c, event) => ({
  state: event.outcome,
  checks_done: event.check_index,
  last_checked_at: event.checked_at,
  // Only 'removed' ends the schedule. Anything else is checked again on the next slot.
  next_check_at: event.outcome === 'removed' ? null : nextCheckAt(c.submitted_at, event.check_index),
  last_error: null,
});

export async function runDueRechecks({ now = new Date(), ports, limit = 20 }) {
  const nowIso = now.toISOString();
  const due = await ports.listDue(nowIso, limit);
  const summary = { examined: due.length, checked: 0, resumed: 0, errors: 0, results: [] };
  for (const c of due) {
    const checkIndex = (c.checks_done ?? 0) + 1;
    const eventKey = checkEventKey(c.case_id, checkIndex);
    try {
      // A previous run already wrote this check's event (crash before updateCase): do not verify again, just finish moving the case.
      const existing = await ports.findEvent(eventKey);
      if (existing) {
        await ports.updateCase(c.case_id, patchFor(c, existing));
        summary.resumed++;
        summary.results.push({ case_id: c.case_id, check_index: checkIndex, outcome: existing.outcome, resumed: true });
        continue;
      }
      const v = await ports.verify(c);
      const decision = decideRemoval({ listingPage: v?.listingPage, second: v?.second });
      const evidence = [];
      for (const a of v?.artifacts ?? []) {
        evidence.push(await storeEvidence({ bucket: ports.evidenceBucket, caseId: c.case_id, checkIndex, phase: a.phase ?? 'after', artifact: a.artifact, bytes: a.bytes, httpStatus: a.httpStatus, capturedAt: nowIso }));
      }
      for (const row of evidence) await ports.storeEvidence(row); // before the event, so an event never points at evidence that was not written
      const { event } = await ports.recordEvent({
        event_key: eventKey,
        case_id: c.case_id,
        check_index: checkIndex,
        checked_at: nowIso,
        recipe_id: c.recipe_id ?? null,
        recipe_version: c.recipe_version ?? null,
        from_state: c.state,
        outcome: decision.state,
        rule: decision.rule,
        signals: decision.signals,
      });
      await ports.updateCase(c.case_id, patchFor(c, event));
      summary.checked++;
      summary.results.push({ case_id: c.case_id, check_index: checkIndex, outcome: event.outcome, resumed: false });
    } catch (e) {
      // verify() or storage failed: nothing is recorded, the case stays due and is tried again on the next run. The message is not stored raw.
      summary.errors++;
      summary.results.push({ case_id: c.case_id, check_index: checkIndex, error: String(e?.name ?? 'Error') });
      try {
        await ports.updateCase(c.case_id, { last_error: String(e?.name ?? 'Error') });
      } catch {
        /* nothing more to do */
      }
    }
  }
  return summary;
}
