// MPC-11671 (F4): the two-signal rule. A case becomes 'removed' only when TWO independent checks both say the listing is gone.
//   signal A: the listing page fetch says gone                         (listing_page)
//   signal B: a second, independent check agrees, one of:
//             search_absence      the broker's search no longer returns the listing
//             profile_http_gone   the profile URL answers 404 or 410
// One signal on its own is 'unknown', never 'removed'. This file is the only place that decides it; nothing else may set 'removed'.
// Pure: no network, no clock, no storage.

export const SIGNAL = Object.freeze({ GONE: 'gone', PRESENT: 'present', UNKNOWN: 'unknown' });
export const SECOND_SIGNAL_KINDS = Object.freeze(['search_absence', 'profile_http_gone']);

/** HTTP status of the profile URL -> a signal. 404 and 410 are 'gone'; 2xx is 'present'; anything else (403, 429, 5xx, 3xx, no answer) says nothing. */
export function profileUrlSignal(httpStatus) {
  if (httpStatus === 404 || httpStatus === 410) return SIGNAL.GONE;
  if (Number.isInteger(httpStatus) && httpStatus >= 200 && httpStatus < 300) return SIGNAL.PRESENT;
  return SIGNAL.UNKNOWN;
}

const isResult = (r) => r === SIGNAL.GONE || r === SIGNAL.PRESENT || r === SIGNAL.UNKNOWN;
const norm = (u) => (typeof u === 'string' ? u.trim().replace(/#.*$/, '').replace(/\/+$/, '').toLowerCase() : null);

/**
 * @param {{ listingPage: { result: string, url?: string }, second?: { kind: string, result: string, url?: string } | null }} input
 * @returns {{ state: 'removed'|'still_listed'|'unknown', rule: string, signals: { listing_page: string, second: { kind: string|null, result: string } } }}
 *
 * Rules, in order:
 *   1. Either signal says 'present'         -> still_listed. A page that still shows the listing outweighs a missing or contrary signal,
 *      so a conflict (one gone, one present) is still_listed, and we never claim a removal we cannot back.
 *   2. Both signals say 'gone' and B is a valid, independent kind -> removed.
 *   3. Anything else (one signal, a signal that could not be read, a second check that is not independent) -> unknown.
 */
export function decideRemoval(input) {
  const listing = isResult(input?.listingPage?.result) ? input.listingPage.result : SIGNAL.UNKNOWN;
  const rawSecond = input?.second ?? null;
  let secondKind = null;
  let second = SIGNAL.UNKNOWN;
  let notIndependent = false;
  if (rawSecond && SECOND_SIGNAL_KINDS.includes(rawSecond.kind) && isResult(rawSecond.result)) {
    secondKind = rawSecond.kind;
    second = rawSecond.result;
    // A profile-URL check that is the very same fetch as the listing page check is one signal counted twice.
    if (rawSecond.kind === 'profile_http_gone' && norm(rawSecond.url) && norm(rawSecond.url) === norm(input?.listingPage?.url)) {
      notIndependent = true;
      second = SIGNAL.UNKNOWN;
    }
  }
  const signals = { listing_page: listing, second: { kind: secondKind, result: second } };
  if (listing === SIGNAL.PRESENT || second === SIGNAL.PRESENT) {
    return { state: 'still_listed', rule: listing === second ? 'both_present' : listing === SIGNAL.GONE || second === SIGNAL.GONE ? 'conflict' : 'one_present', signals };
  }
  if (listing === SIGNAL.GONE && second === SIGNAL.GONE) return { state: 'removed', rule: 'both_gone', signals };
  return { state: 'unknown', rule: notIndependent ? 'second_not_independent' : listing === SIGNAL.GONE || second === SIGNAL.GONE ? 'one_signal' : 'no_signal', signals };
}

/** True only when these stored signals would be decided 'removed'. The receipt uses it so a stored state alone can never print a confirmed removal. */
export function signalsConfirmRemoval(signals) {
  if (!signals || !signals.second) return false;
  return decideRemoval({ listingPage: { result: signals.listing_page }, second: { kind: signals.second.kind, result: signals.second.result } }).state === 'removed';
}
