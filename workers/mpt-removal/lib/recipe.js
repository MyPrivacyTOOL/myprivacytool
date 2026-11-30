// MPC-11668: the recipe contract. A recipe is reviewed, versioned code (never config) for ONE broker.
//
// Hard rules, enforced here and not just documented:
//  - verify() returns exactly 'listed' | 'removed' | 'unknown'. A bare boolean (or anything else) is rejected.
//  - 'removed' needs two independent signals (page content AND search result). A recipe that declares fewer is rejected, and
//    runVerify() refuses a 'removed' verdict from such a recipe. A single re-check can be wrong (cached page, A/B, other URL).
//  - No CAPTCHA solving, no login automation, no ID upload, no proxy rotation: a recipe that declares any of those is rejected.
//    A wall means needsHuman with a reason code, and the engine stops.

export const VERDICTS = Object.freeze(['listed', 'removed', 'unknown']);
// Why a human is needed. Codes only, never free text, so nothing personal can end up in last_error.
export const NEEDS_HUMAN_REASONS = Object.freeze(['captcha', 'login_wall', 'id_upload', 'phone_verification', 'blocked_network', 'manual_review']);
// The independent signals behind a 'removed' verdict (build spec risk "the false-confidence trap").
export const REMOVAL_SIGNALS = Object.freeze(['page_content', 'search_result']);
export const MIN_REMOVAL_SIGNALS = 2;
export const MAX_RATE_LIMIT_PER_HOUR = 600;

const ALLOWED_KEYS = new Set([
  'id', 'version', 'name', 'domain', 'optOutUrl', 'requiredFields', 'submit', 'confirmEmail', 'verify',
  'rateLimitPerHour', 'needsHuman', 'removalSignals',
]);
// Capabilities this product will not have. Listed so the error names the rule that was broken, not just "unknown key".
const FORBIDDEN_KEYS = new Set([
  'captchaSolver', 'solveCaptcha', 'captchaApiKey', 'proxy', 'proxies', 'proxyPool', 'rotateProxy',
  'login', 'credentials', 'password', 'idUpload', 'idDocument', 'fingerprintSpoof',
]);
const FORBIDDEN_FIELDS = new Set(['id_document', 'government_id', 'passport', 'drivers_license', 'ssn', 'selfie', 'photo', 'password']);

export class RecipeError extends Error {
  constructor(code, detail) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'RecipeError';
    this.code = code;
  }
}

const isFn = (v) => typeof v === 'function';
const isStr = (v) => typeof v === 'string' && v.trim() !== '';

/** Validate a recipe's shape. Never throws; returns { ok, errors } where errors are stable codes. */
export function validateRecipe(r) {
  const errors = [];
  if (!r || typeof r !== 'object' || Array.isArray(r)) return { ok: false, errors: ['not_an_object'] };

  for (const k of Object.keys(r)) {
    if (FORBIDDEN_KEYS.has(k)) errors.push(`forbidden_capability:${k}`);
    else if (!ALLOWED_KEYS.has(k)) errors.push(`unknown_key:${k}`);
  }

  if (!isStr(r.id) || !/^[a-z][a-z0-9-]*$/.test(r.id)) errors.push('id_invalid');
  if (!Number.isInteger(r.version) || r.version < 1) errors.push('version_not_positive_integer');
  if (!isStr(r.domain) || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(r.domain)) errors.push('domain_invalid');
  if (r.optOutUrl !== undefined && !(isStr(r.optOutUrl) && r.optOutUrl.startsWith('https://'))) errors.push('opt_out_url_not_https');

  if (!Array.isArray(r.requiredFields) || r.requiredFields.length === 0 || !r.requiredFields.every(isStr)
      || new Set(r.requiredFields).size !== r.requiredFields.length) {
    errors.push('required_fields_invalid');
  } else if (r.requiredFields.some((f) => FORBIDDEN_FIELDS.has(f))) {
    errors.push('required_fields_forbidden');
  }

  if (!isFn(r.submit)) errors.push('submit_not_a_function');
  if (!isFn(r.verify)) errors.push('verify_not_a_function');

  // confirmEmail: {from, subject}, or an explicit null for a broker with no email step (the property must still be present).
  if (!('confirmEmail' in r)) {
    errors.push('confirm_email_missing');
  } else if (r.confirmEmail !== null) {
    const c = r.confirmEmail;
    if (!c || typeof c !== 'object') errors.push('confirm_email_invalid');
    else {
      if (!isStr(c.from) || c.from.includes('@')) errors.push('confirm_email_from_invalid');
      if (!(c.subject instanceof RegExp || isStr(c.subject))) errors.push('confirm_email_subject_invalid');
    }
  }

  if (!Number.isInteger(r.rateLimitPerHour) || r.rateLimitPerHour < 1 || r.rateLimitPerHour > MAX_RATE_LIMIT_PER_HOUR) errors.push('rate_limit_invalid');

  if (!Array.isArray(r.needsHuman) || !r.needsHuman.every((x) => NEEDS_HUMAN_REASONS.includes(x)) || new Set(r.needsHuman).size !== r.needsHuman.length) {
    errors.push('needs_human_invalid');
  }

  const sig = r.removalSignals;
  if (!Array.isArray(sig) || !sig.every((s) => REMOVAL_SIGNALS.includes(s))) errors.push('removal_signals_invalid');
  else if (new Set(sig).size < MIN_REMOVAL_SIGNALS) errors.push('removed_needs_two_independent_signals');

  return { ok: errors.length === 0, errors };
}

export function assertRecipe(r) {
  const { ok, errors } = validateRecipe(r);
  if (!ok) throw new RecipeError('recipe_invalid', `${r && r.id ? r.id : '?'} [${errors.join(', ')}]`);
  return r;
}

/**
 * Build a verify() verdict from independent checks. Each check returns 'gone' | 'present' | 'unknown'.
 *  - any 'present'            -> 'listed'
 *  - every check 'gone'       -> 'removed' (needs at least two checks)
 *  - anything else            -> 'unknown'
 * A check that throws counts as 'unknown', never as 'gone'.
 */
export async function evaluateRemoval(page, person, checks) {
  const names = Object.keys(checks || {});
  if (new Set(names).size < MIN_REMOVAL_SIGNALS) throw new RecipeError('removed_needs_two_independent_signals', 'evaluateRemoval');
  const results = [];
  for (const n of names) {
    let v;
    try { v = await checks[n](page, person); } catch { v = 'unknown'; }
    results.push(v === 'gone' || v === 'present' ? v : 'unknown');
  }
  if (results.includes('present')) return 'listed';
  if (results.every((v) => v === 'gone')) return 'removed';
  return 'unknown';
}

/**
 * Run a recipe's verify() through the contract. Returns { verdict, outcome, recipeId, recipeVersion, signals }.
 * Throws RecipeError for a bare boolean / any value outside VERDICTS, and for 'removed' without two declared signals.
 * outcome feeds autoDisable: 'unknown' is a failure for that purpose, 'listed' and 'removed' are working answers.
 */
export async function runVerify(recipe, page, person) {
  assertRecipe(recipe);
  const verdict = await recipe.verify(page, person);
  if (!VERDICTS.includes(verdict)) {
    throw new RecipeError('verify_bad_verdict', `${recipe.id}@${recipe.version} returned ${typeof verdict}, expected one of ${VERDICTS.join('|')}`);
  }
  if (verdict === 'removed' && new Set(recipe.removalSignals).size < MIN_REMOVAL_SIGNALS) {
    throw new RecipeError('removed_without_evidence', `${recipe.id}@${recipe.version}`);
  }
  return {
    verdict,
    outcome: verdict === 'unknown' ? 'unknown' : 'ok',
    recipeId: recipe.id,
    recipeVersion: recipe.version,
    signals: verdict === 'removed' ? [...new Set(recipe.removalSignals)] : [],
  };
}
