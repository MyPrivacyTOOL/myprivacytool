// MPC-11668: recipe contract. node --test, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRecipe, assertRecipe, runVerify, evaluateRemoval, RecipeError, VERDICTS } from '../lib/recipe.js';
import { RECIPES } from '../recipes/index.js';
import { goodRecipe, PERSON, html, json } from './helpers.mjs';

test('a well-formed recipe validates', () => {
  assert.deepEqual(validateRecipe(goodRecipe()), { ok: true, errors: [] });
});

test('a recipe that would return "removed" from a single signal is rejected by validation', () => {
  const r = goodRecipe({ removalSignals: ['page_content'], verify: async () => 'removed' });
  const v = validateRecipe(r);
  assert.equal(v.ok, false);
  assert.ok(v.errors.includes('removed_needs_two_independent_signals'));
  assert.throws(() => assertRecipe(r), RecipeError);
  // duplicates do not count as two signals
  assert.ok(validateRecipe(goodRecipe({ removalSignals: ['page_content', 'page_content'] })).errors.includes('removed_needs_two_independent_signals'));
  // and the runtime guard refuses it too, even if someone skips validation
  assert.rejects(runVerify(r, {}, PERSON), (e) => e.code === 'recipe_invalid');
});

test('evaluateRemoval itself refuses to build a verdict from fewer than two checks', async () => {
  await assert.rejects(evaluateRemoval({}, PERSON, { page_content: () => 'gone' }), (e) => e.code === 'removed_needs_two_independent_signals');
});

test('a bare boolean verdict is rejected (true, false, undefined, strings outside the set)', async () => {
  for (const bad of [true, false, undefined, null, 'gone', 'REMOVED', 1]) {
    await assert.rejects(runVerify(goodRecipe({ verify: async () => bad }), {}, PERSON), (e) => e.code === 'verify_bad_verdict', String(bad));
  }
  for (const ok of VERDICTS) {
    const r = await runVerify(goodRecipe({ verify: async () => ok }), {}, PERSON);
    assert.equal(r.verdict, ok);
    assert.equal(r.recipeVersion, 1, 'recipe version recorded on every attempt');
  }
});

test('required keys: version must be a positive integer, and every declared part is checked', () => {
  const bad = (over) => validateRecipe(goodRecipe(over)).errors;
  assert.ok(bad({ version: undefined }).includes('version_not_positive_integer'));
  assert.ok(bad({ version: 1.5 }).includes('version_not_positive_integer'));
  assert.ok(bad({ version: '1' }).includes('version_not_positive_integer'));
  assert.ok(bad({ version: 0 }).includes('version_not_positive_integer'));
  assert.ok(bad({ id: 'Bad Id' }).includes('id_invalid'));
  assert.ok(bad({ requiredFields: [] }).includes('required_fields_invalid'));
  assert.ok(bad({ submit: null }).includes('submit_not_a_function'));
  assert.ok(bad({ verify: 'x' }).includes('verify_not_a_function'));
  assert.ok(bad({ rateLimitPerHour: 0 }).includes('rate_limit_invalid'));
  assert.ok(bad({ rateLimitPerHour: undefined }).includes('rate_limit_invalid'));
  assert.ok(bad({ needsHuman: ['telepathy'] }).includes('needs_human_invalid'));
  assert.ok(bad({ needsHuman: undefined }).includes('needs_human_invalid'));
  assert.ok(bad({ confirmEmail: { from: 'a@b.com', subject: /x/ } }).includes('confirm_email_from_invalid'));
  assert.ok(bad({ confirmEmail: { from: 'b.com' } }).includes('confirm_email_subject_invalid'));
  const noEmailProp = goodRecipe(); delete noEmailProp.confirmEmail;
  assert.ok(validateRecipe(noEmailProp).errors.includes('confirm_email_missing'));
  assert.equal(validateRecipe(goodRecipe({ confirmEmail: null })).ok, true, 'explicit null = broker has no email step');
  assert.equal(validateRecipe(null).ok, false);
});

test('no CAPTCHA solving, login automation, ID upload or proxy rotation can be declared', () => {
  for (const k of ['captchaSolver', 'solveCaptcha', 'proxy', 'proxyPool', 'login', 'credentials', 'idUpload']) {
    assert.ok(validateRecipe(goodRecipe({ [k]: true })).errors.includes(`forbidden_capability:${k}`), k);
  }
  assert.ok(validateRecipe(goodRecipe({ requiredFields: ['full_name', 'government_id'] })).errors.includes('required_fields_forbidden'));
  assert.ok(validateRecipe(goodRecipe({ somethingNew: 1 })).errors.includes('unknown_key:somethingNew'));
});

test('the three shipped recipes validate, carry a version and a needsHuman list, and have unique ids', () => {
  const ids = Object.values(RECIPES).map((r) => r.id);
  assert.deepEqual(ids.sort(), ['beenverified', 'spokeo', 'whitepages']);
  for (const r of Object.values(RECIPES)) {
    assert.deepEqual(validateRecipe(r), { ok: true, errors: [] }, r.id);
    assert.ok(Number.isInteger(r.version) && r.version >= 1);
    assert.ok(Array.isArray(r.needsHuman));
  }
});

// Per-broker verify() against the synthetic fixtures. Every verdict needs BOTH signals; one signal alone is never "removed".
const people = { spokeo: 'spokeo', whitepages: 'whitepages', beenverified: 'beenverified' };
for (const id of Object.keys(people)) {
  const recipe = RECIPES[id];
  const listing = (extra = {}) => ({ url: `https://www.${recipe.domain}/x`, status: 200, html: html(`${id}-listing.html`), search: json(`${id}-search-listed.json`), ...extra });

  test(`${id}: listed page and listed search -> listed`, async () => {
    assert.equal((await runVerify(recipe, listing(), PERSON)).verdict, 'listed');
  });
  test(`${id}: 404 page AND empty search -> removed, with both signals named`, async () => {
    const r = await runVerify(recipe, { status: 404, html: '', search: json(`${id}-search-empty.json`) }, PERSON);
    assert.equal(r.verdict, 'removed');
    assert.deepEqual([...r.signals].sort(), ['page_content', 'search_result']);
  });
  test(`${id}: gone-marker page AND empty search -> removed`, async () => {
    assert.equal((await runVerify(recipe, { status: 200, html: html(`${id}-gone.html`), search: json(`${id}-search-empty.json`) }, PERSON)).verdict, 'removed');
  });
  test(`${id}: page gone but search still lists the person -> listed (a cached or alternate URL is not a removal)`, async () => {
    assert.equal((await runVerify(recipe, { status: 404, html: '', search: json(`${id}-search-listed.json`) }, PERSON)).verdict, 'listed');
  });
  test(`${id}: page gone but the search signal is missing or failed -> unknown, never removed`, async () => {
    assert.equal((await runVerify(recipe, { status: 404, html: '' }, PERSON)).verdict, 'unknown');
    assert.equal((await runVerify(recipe, { status: 404, html: '', search: json('search-failed.json') }, PERSON)).verdict, 'unknown');
  });
  test(`${id}: a CAPTCHA or "access denied" wall, or a 403, is never read as removed`, async () => {
    for (const p of [{ status: 200, html: html('wall-captcha.html') }, { status: 200, html: html('wall-blocked.html') }, { status: 403, html: html('wall-blocked.html') }, { status: 429, html: '' }, { status: 500, html: '' }]) {
      const r = await runVerify(recipe, { ...p, search: json(`${id}-search-empty.json`) }, PERSON);
      assert.equal(r.verdict, 'unknown', JSON.stringify({ status: p.status }));
      assert.equal(r.outcome, 'unknown');
    }
  });
  test(`${id}: a 200 page with neither the person nor a gone marker is unknown, not removed`, async () => {
    assert.equal((await runVerify(recipe, { status: 200, html: '<html><body>Welcome</body></html>', search: json(`${id}-search-empty.json`) }, PERSON)).verdict, 'unknown');
  });
}
