// MPC-11671 (F4, on the MPC-11668 engine): when a submitted case is checked again. T+14 days, then T+30 days from submission, then monthly.
// "Monthly" = one calendar month at a time after T+30, in UTC, keeping the day of month (clamped to the month's last day, so 31 Jan -> 28 Feb -> 31 Mar).
// Pure: the caller passes the dates.

const DAY_MS = 86_400_000;
export const FIRST_CHECK_DAYS = 14;
export const SECOND_CHECK_DAYS = 30;

const toDate = (v) => {
  const d = v instanceof Date ? new Date(v.getTime()) : new Date(v);
  if (Number.isNaN(d.getTime())) throw new Error('schedule: invalid date');
  return d;
};

export function addMonthsUTC(date, months) {
  const d = toDate(date);
  const day = d.getUTCDate();
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1, d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target;
}

/** ISO time of the check after `checksDone` completed checks (0 = the first re-check, at T+14). */
export function nextCheckAt(submittedAt, checksDone) {
  if (!Number.isInteger(checksDone) || checksDone < 0) throw new Error('schedule: checksDone must be a whole number, 0 or more');
  const t = toDate(submittedAt);
  if (checksDone === 0) return new Date(t.getTime() + FIRST_CHECK_DAYS * DAY_MS).toISOString();
  const t30 = new Date(t.getTime() + SECOND_CHECK_DAYS * DAY_MS);
  if (checksDone === 1) return t30.toISOString();
  return addMonthsUTC(t30, checksDone - 1).toISOString();
}

/** The first `count` scheduled check times, for the receipt. */
export function recheckDates(submittedAt, count) {
  return Array.from({ length: count }, (_, i) => nextCheckAt(submittedAt, i));
}

/**
 * The first scheduled slot at or after the `checksDone`-th that falls strictly AFTER `afterIso` (the time of the check just made). Normally that is the
 * slot `checksDone` itself. If the scheduler was down and the check ran late, the slots it missed are skipped, so a case is never checked twice in a row
 * just to catch up. Strictly after also lets a run tell an applied case (next_check_at > the event's time) from one whose update was lost (<=).
 */
export function nextCheckAfter(submittedAt, checksDone, afterIso) {
  const after = toDate(afterIso).getTime();
  for (let k = checksDone; k < checksDone + 1000; k++) {
    const t = nextCheckAt(submittedAt, k);
    if (new Date(t).getTime() > after) return t;
  }
  throw new Error('schedule: no slot after that time');
}
