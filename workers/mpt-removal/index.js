// MPC-11668: mpt-removal entry point. Deliberately inert: the recipe engine lives in lib/ and recipes/ and is exercised by
// test/*.test.mjs only. No queue consumer, no route and no binding until MPC-11666 provisions them. workers_dev = false and there
// is no deploy workflow, so this cannot be reached from the internet.
export { VERDICTS, validateRecipe, assertRecipe, runVerify } from './lib/recipe.js';
export { STATES, TRANSITIONS, assertTransition } from './lib/state.js';
export { recordOutcome, isDisabled } from './lib/autoDisable.js';
export { runSubmit } from './lib/run.js';
export { RECIPES } from './recipes/index.js';

export default {
  async fetch() {
    return new Response('mpt-removal is not live', { status: 404 });
  },
};
