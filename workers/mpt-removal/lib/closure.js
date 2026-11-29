// MPC-11667c / decision 7: closing a case. This is the ONLY place that builds a patch with is_open = false.
//
// A case is closed for exactly one of four reasons, each a person's or the business's decision, never a timer:
//   cancelled           the user cancelled
//   blocked             no lawful automated route exists (the broker needs a CAPTCHA, login or ID check; we never bypass it)
//   subscription_ended  the subscription ended
//   superseded          another case replaced this one
// The re-check scheduler (lib/recheck.js) never imports this file, and lib/rows.js casePatchToRow does not carry these columns, so no scheduler path can set them.
// The database backs this up: removal_tasks_closed_reason_check names the four, removal_tasks_closed_consistent refuses a closed row without a reason and a time.

export const CLOSE_REASONS = Object.freeze(['cancelled', 'blocked', 'subscription_ended', 'superseded']);

export class ClosureError extends Error {
  constructor(code, reason) {
    super(`${code}: ${String(reason)}`);
    this.name = 'ClosureError';
    this.code = code;
  }
}

/** The removal_tasks patch that closes a case. `now` is passed in so the result is testable. Throws unless `reason` is one of the four. */
export function closePatch(reason, now = new Date()) {
  if (!CLOSE_REASONS.includes(reason)) throw new ClosureError('invalid_close_reason', reason);
  const at = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(at.getTime())) throw new ClosureError('invalid_close_time', now);
  return { is_open: false, closed_at: at.toISOString(), closed_reason: reason, next_check_at: null };
}
