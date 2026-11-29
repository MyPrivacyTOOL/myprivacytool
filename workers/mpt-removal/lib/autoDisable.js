// MPC-11668: auto-disable. Three consecutive blocked/unknown outcomes for ONE recipe version disable that version and raise
// exactly one alert flag. Pure functions over a plain JSON object, so the caller can persist it anywhere (D1, Supabase).
// This task only RETURNS the flag; it sends no email or Slack message.
//
//   outcome 'blocked' | 'unknown'      failure: counts towards the three
//   outcome 'ok' | 'listed' | 'removed' the recipe worked: resets the count
//   outcome 'needs_human'              neutral: a wall is a fact about the broker, not a recipe fault; count unchanged
//
// Keyed by `${id}@${version}`, so a version bump (a form change fixed) starts clean while the old version stays disabled.

export const FAILURE_LIMIT = 3;
export const FAILURE_OUTCOMES = Object.freeze(['blocked', 'unknown']);
export const WORKING_OUTCOMES = Object.freeze(['ok', 'listed', 'removed']);
export const NEUTRAL_OUTCOMES = Object.freeze(['needs_human']);

export const keyOf = (recipeId, version) => `${recipeId}@${version}`;
export const emptyState = () => ({});

export function isDisabled(state, recipeId, version) {
  return Boolean(state && state[keyOf(recipeId, version)] && state[keyOf(recipeId, version)].disabled);
}

/**
 * Record one attempt outcome. Returns { state, disabled, alert }.
 * `alert` is null except on the single call that disables the recipe version, where it is
 * { recipeId, version, reason: 'three_consecutive_failures', outcomes: [...] }. A fourth failure returns alert null.
 */
export function recordOutcome(state, { recipeId, version, outcome }) {
  if (typeof recipeId !== 'string' || !recipeId) throw new TypeError('recipeId required');
  if (!Number.isInteger(version) || version < 1) throw new TypeError('version must be a positive integer');
  const known = [...FAILURE_OUTCOMES, ...WORKING_OUTCOMES, ...NEUTRAL_OUTCOMES];
  if (!known.includes(outcome)) throw new TypeError(`unknown outcome: ${String(outcome)}`);

  const key = keyOf(recipeId, version);
  const prev = (state && state[key]) || { consecutiveFailures: 0, disabled: false, recent: [] };
  let next = { ...prev, recent: [...prev.recent] };
  let alert = null;

  if (prev.disabled) {
    // Already disabled and already alerted: keep the record, never alert again.
    next.recent = [...prev.recent, outcome].slice(-10);
    return { state: { ...state, [key]: next }, disabled: true, alert: null };
  }

  if (FAILURE_OUTCOMES.includes(outcome)) {
    next.consecutiveFailures = prev.consecutiveFailures + 1;
    next.recent = [...prev.recent, outcome].slice(-FAILURE_LIMIT);
    if (next.consecutiveFailures >= FAILURE_LIMIT) {
      next.disabled = true;
      alert = { recipeId, version, reason: 'three_consecutive_failures', outcomes: [...next.recent] };
    }
  } else if (WORKING_OUTCOMES.includes(outcome)) {
    next.consecutiveFailures = 0;
    next.recent = [];
  }
  return { state: { ...state, [key]: next }, disabled: next.disabled, alert };
}
