// MPC-11668: the engine's submit step. A recipe with needsHuman set never calls submit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runSubmit, stopForHuman } from '../lib/run.js';
import { RECIPES } from '../recipes/index.js';
import { goodRecipe, PERSON } from './helpers.mjs';
import { recordOutcome, emptyState } from '../lib/autoDisable.js';

const counting = (impl) => { const f = async (...a) => { f.calls++; return impl(...a); }; f.calls = 0; return f; };

test('a recipe with needsHuman set never calls submit', async () => {
  for (const reason of ['captcha', 'login_wall', 'id_upload', 'phone_verification', 'blocked_network', 'manual_review']) {
    const submit = counting(async () => ({ ok: true }));
    const r = await runSubmit(goodRecipe({ needsHuman: [reason], submit }), {}, PERSON);
    assert.equal(submit.calls, 0, reason);
    assert.equal(r.state, 'human_required');
    assert.deepEqual(r.needsHuman, [reason]);
    assert.equal(r.outcome, 'needs_human');
    assert.equal(r.submitCalled, false);
    assert.equal(r.recipeVersion, 1, 'version recorded on every attempt');
  }
});

test('the three shipped recipes each stop for a human with a reason code, and their own submit also refuses to proceed', async () => {
  const expected = { spokeo: 'captcha', whitepages: 'phone_verification', beenverified: 'captcha' };
  for (const [id, reason] of Object.entries(expected)) {
    const recipe = RECIPES[id];
    assert.deepEqual(recipe.needsHuman, [reason], id);
    const r = await runSubmit(recipe, { poisoned: true }, PERSON);
    assert.equal(r.state, 'human_required');
    assert.deepEqual(r.needsHuman, [reason]);
    assert.equal(r.submitCalled, false);
    assert.deepEqual(await recipe.submit({}, PERSON), { needsHuman: reason }, 'defence in depth: submit itself only hands off');
  }
});

test('a recipe with no needsHuman calls submit once, and ok moves to awaiting_email (or submitted when there is no email step)', async () => {
  const submit = counting(async () => ({ ok: true, evidence: { shot: 'before' } }));
  const r = await runSubmit(goodRecipe({ submit }), {}, PERSON);
  assert.equal(submit.calls, 1);
  assert.equal(r.state, 'awaiting_email');
  assert.equal(r.outcome, 'ok');
  assert.deepEqual(r.evidence, { shot: 'before' });
  assert.equal((await runSubmit(goodRecipe({ confirmEmail: null }), {}, PERSON)).state, 'submitted');
});

test('a wall found at runtime hands off to a human and stops', async () => {
  const r = await runSubmit(goodRecipe({ submit: async () => stopForHuman('captcha') }), {}, PERSON);
  assert.equal(r.state, 'human_required');
  assert.deepEqual(r.needsHuman, ['captcha']);
  const odd = await runSubmit(goodRecipe({ submit: async () => ({ needsHuman: 'free text with Jane Testperson' }) }), {}, PERSON);
  assert.deepEqual(odd.needsHuman, ['manual_review'], 'unknown reasons collapse to a code, so no personal data leaks into last_error');
});

test('failures are named by code and never carry the error message', async () => {
  const threw = await runSubmit(goodRecipe({ submit: async () => { throw new Error('boom Jane Testperson 12 Elm St'); } }), {}, PERSON);
  assert.equal(threw.state, 'blocked'); assert.equal(threw.reason, 'submit_threw'); assert.equal(threw.outcome, 'blocked');
  assert.ok(!JSON.stringify(threw).includes('Jane'));
  for (const bad of [true, false, undefined, 'ok']) assert.equal((await runSubmit(goodRecipe({ submit: async () => bad }), {}, PERSON)).reason, 'submit_bad_result', String(bad));
  assert.equal((await runSubmit(goodRecipe({ submit: async () => ({ ok: false }) }), {}, PERSON)).reason, 'submit_failed');
});

test('missing required fields block before submit is called', async () => {
  const submit = counting(async () => ({ ok: true }));
  const r = await runSubmit(goodRecipe({ submit, requiredFields: ['full_name', 'phone'] }), {}, { full_name: 'Jane Testperson', phone: '  ' });
  assert.equal(submit.calls, 0);
  assert.equal(r.state, 'blocked'); assert.equal(r.reason, 'missing_required_fields'); assert.deepEqual(r.missing, ['phone']);
});

test('an invalid recipe is refused before anything runs', async () => {
  await assert.rejects(runSubmit(goodRecipe({ version: undefined }), {}, PERSON), (e) => e.code === 'recipe_invalid');
});

test('outcomes from runSubmit feed autoDisable: three blocked attempts disable the recipe version once', async () => {
  const recipe = goodRecipe({ submit: async () => ({ ok: false }) });
  let state = emptyState(); const alerts = [];
  for (let i = 0; i < 4; i++) {
    const r = await runSubmit(recipe, {}, PERSON);
    const o = recordOutcome(state, { recipeId: r.recipeId, version: r.recipeVersion, outcome: r.outcome });
    state = o.state; if (o.alert) alerts.push(o.alert);
  }
  assert.equal(alerts.length, 1);
});
