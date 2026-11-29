// MPC-11668: Whitepages (US). Source: src/data/optOutGuides.json (slug "whitepages", lastVerified 2026-10-05): listing URL, then a
// suppression request that requires an automated phone call with a code shown on screen. No email step. That is phone
// verification, which this product does not automate, so submit is a human step. verify() is the automatable part.
import { evaluateRemoval } from '../lib/recipe.js';
import { pageContentCheck, searchResultCheck } from '../lib/signals.js';
import { stopForHuman } from '../lib/run.js';

const DOMAIN = 'whitepages.com';
// UNVERIFIED placeholder: replace with a real removed-listing page recorded by the MPC-11665 spike / MPC-11675 pilot.
const GONE_MARKERS = [/page (was )?not found/, /no longer (available|listed)/];

export const whitepages = {
  id: 'whitepages',
  version: 1,
  name: 'Whitepages (US)',
  domain: DOMAIN,
  optOutUrl: 'https://www.whitepages.com/suppression-requests',
  requiredFields: ['full_name', 'city', 'state', 'phone', 'listing_url'],
  removalSignals: ['page_content', 'search_result'],
  needsHuman: ['phone_verification'],
  rateLimitPerHour: 6,
  confirmEmail: null, // no email step in the flow; explicit null, not an omission
  submit: async () => stopForHuman('phone_verification'),
  verify: (page, person) => evaluateRemoval(page, person, {
    page_content: pageContentCheck(GONE_MARKERS),
    search_result: searchResultCheck(DOMAIN),
  }),
};
