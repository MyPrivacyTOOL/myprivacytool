// MPC-11668: the engine's submit step. A recipe with needsHuman set is NEVER asked to submit: the case goes to human_required
// and the engine stops. Every result carries recipeId + recipeVersion (build spec rule 2) and an `outcome` for autoDisable.
// last_error-style fields hold reason CODES only, never page text or personal data.

import { assertRecipe, NEEDS_HUMAN_REASONS } from './recipe.js';

const result = (recipe, state, outcome, extra = {}) => ({
  state, outcome, recipeId: recipe.id, recipeVersion: recipe.version, ...extra,
});

/** Helper for recipes: stop and hand to a human. */
export const stopForHuman = (reason) => ({ needsHuman: reason });

export async function runSubmit(recipe, page, person) {
  assertRecipe(recipe);

  if (recipe.needsHuman.length > 0) {
    return result(recipe, 'human_required', 'needs_human', { needsHuman: [...recipe.needsHuman], submitCalled: false });
  }
  const missing = recipe.requiredFields.filter((f) => !person || person[f] === undefined || person[f] === null || String(person[f]).trim() === '');
  if (missing.length) {
    return result(recipe, 'blocked', 'blocked', { reason: 'missing_required_fields', missing, submitCalled: false });
  }

  let r;
  try {
    r = await recipe.submit(page, person);
  } catch {
    return result(recipe, 'blocked', 'blocked', { reason: 'submit_threw', submitCalled: true });
  }
  if (!r || typeof r !== 'object') {
    return result(recipe, 'blocked', 'blocked', { reason: 'submit_bad_result', submitCalled: true });
  }
  if (r.needsHuman !== undefined) {
    const reason = NEEDS_HUMAN_REASONS.includes(r.needsHuman) ? r.needsHuman : 'manual_review';
    return result(recipe, 'human_required', 'needs_human', { needsHuman: [reason], submitCalled: true });
  }
  if (r.ok === true) {
    // Every recipe that submits then waits for the broker's confirmation email, or (confirmEmail null) goes straight to submitted.
    return result(recipe, recipe.confirmEmail ? 'awaiting_email' : 'submitted', 'ok', { evidence: r.evidence ?? null, submitCalled: true });
  }
  return result(recipe, 'blocked', 'blocked', { reason: 'submit_failed', submitCalled: true });
}
