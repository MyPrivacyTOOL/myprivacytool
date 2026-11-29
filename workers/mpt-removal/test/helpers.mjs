// MPC-11668 test helpers: load synthetic fixtures (see fixtures/README.md) into the `page` shape the verify() checks read.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('./fixtures/', import.meta.url));
export const html = (name) => readFileSync(`${dir}${name}`, 'utf8');
export const json = (name) => JSON.parse(readFileSync(`${dir}${name}`, 'utf8'));

export const PERSON = Object.freeze({
  full_name: 'Jane Testperson', city: 'Springfield', state: 'IL', email: 'jane@example.test', phone: '+15555550100',
  listing_url: 'https://example.test/jane',
});

/** A valid recipe to mutate in tests. Passes validateRecipe. */
export const goodRecipe = (over = {}) => ({
  id: 'testbroker', version: 1, name: 'Test', domain: 'testbroker.example.com',
  requiredFields: ['full_name', 'city'], removalSignals: ['page_content', 'search_result'],
  needsHuman: [], rateLimitPerHour: 6, confirmEmail: { from: 'testbroker.example.com', subject: /confirm/i },
  submit: async () => ({ ok: true }), verify: async () => 'unknown', ...over,
});
