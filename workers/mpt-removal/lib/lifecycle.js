// MPC-11671 / decision 7 (MPC-11667c): what happens to a case after a check, and after a person acts. Pure. Every move goes through assertTransition, so the
// table in state.js is the only place that says which state may follow which.
//
// `attempts` (removal_tasks.attempts) is ONE counter with one meaning: how many unsuccessful tries the case has used since it last reached `removed` or a person
// last took it over. A re-filing (still_listed -> submitting) uses one; an inconclusive re-check (recheck_due -> recheck_due) uses one. MAX_ATTEMPTS is the budget.
//   - still_listed retries exactly MAX_ATTEMPTS times (attempts 0 -> 3), and the next still_listed goes to human_required.
//   - after MAX_ATTEMPTS inconclusive checks the case goes to human_required: never to removed, never an endless loop.
// The decision gives both rules the same column and the same number; sharing the budget is the reading that needs no new column. A conclusive `removed` resets it.

import { assertTransition, HUMAN_ACTOR } from './state.js';

export const MAX_ATTEMPTS = 3;

/**
 * What a check does to a case.
 *   c      { state, attempts }   the case before the check ('submitted', 'recheck_due' or 'removed')
 *   result { verdict, signals }  runVerify()'s answer: removed | listed | unknown
 * Returns { observed, state, attempts, relisted }:
 *   observed  what the check saw, for the event row (removed | still_listed | recheck_due)
 *   state     where the case goes next (listed becomes a re-filing, or a person once the budget is spent)
 *   attempts  the new counter
 *   relisted  true when a case that had been removed is found listed again
 */
export function afterCheck(c, result) {
  const from = c.state;
  const attempts = Number.isInteger(c.attempts) && c.attempts >= 0 ? c.attempts : 0;
  if (from !== 'recheck_due') assertTransition(from, 'recheck_due'); // submitted -> recheck_due, removed -> recheck_due; anything else throws
  if (result.verdict === 'removed') {
    assertTransition('recheck_due', 'removed', { evidence: { signals: result.signals } }); // the two-signal gate
    return { observed: 'removed', state: 'removed', attempts: 0, relisted: false };
  }
  if (result.verdict === 'listed') {
    assertTransition('recheck_due', 'still_listed');
    const relisted = from === 'removed';
    if (attempts < MAX_ATTEMPTS) return { observed: 'still_listed', state: assertTransition('still_listed', 'submitting'), attempts: attempts + 1, relisted };
    return { observed: 'still_listed', state: assertTransition('still_listed', 'human_required'), attempts, relisted };
  }
  // inconclusive: one signal, a wall, a failed search. We do not know, so the case is not removed, and it is not left to loop for ever.
  const used = attempts + 1;
  if (used >= MAX_ATTEMPTS) return { observed: 'recheck_due', state: assertTransition('recheck_due', 'human_required'), attempts: used, relisted: false };
  return { observed: 'recheck_due', state: assertTransition('recheck_due', 'recheck_due'), attempts: used, relisted: false };
}

/**
 * A person takes a blocked or human_required case back to `submitting` (or another legal state). Only this path leaves those states; the scheduler has no
 * actor, so assertTransition refuses it. The retry budget starts again because a person has looked at the case.
 */
export function resumeByHuman(from, to = 'submitting') {
  return { state: assertTransition(from, to, { actor: HUMAN_ACTOR }), attempts: 0, last_error: null };
}
