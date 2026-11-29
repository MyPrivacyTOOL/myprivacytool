// MPC-11668: Spokeo. Source for the flow: src/data/optOutGuides.json (slug "spokeo", lastVerified 2026-10-05): profile URL + email,
// then an "I'm not a robot" check, then a confirmation email (link valid 72 h). We do NOT solve the CAPTCHA, so submit is a human
// step today. verify() and the confirmation email are the automatable parts. Bump `version` on ANY change to this file's behaviour.
import { evaluateRemoval } from '../lib/recipe.js';
import { pageContentCheck, searchResultCheck } from '../lib/signals.js';
import { stopForHuman } from '../lib/run.js';

const DOMAIN = 'spokeo.com';
// UNVERIFIED placeholder: replace with the wording of a real removed-profile page recorded by the MPC-11665 spike.
const GONE_MARKERS = [/profile (was )?not found/, /no longer (available|listed)/];

export const spokeo = {
  id: 'spokeo',
  version: 1,
  name: 'Spokeo',
  domain: DOMAIN,
  optOutUrl: 'https://www.spokeo.com/optout',
  requiredFields: ['full_name', 'city', 'state', 'email', 'listing_url'],
  removalSignals: ['page_content', 'search_result'],
  needsHuman: ['captcha'],
  // Conservative guest rate; no broker publishes one. Enforced by the queue, declared here.
  rateLimitPerHour: 6,
  confirmEmail: { from: 'spokeo.com', subject: /confirm|verify/i },
  submit: async () => stopForHuman('captcha'),
  verify: (page, person) => evaluateRemoval(page, person, {
    page_content: pageContentCheck(GONE_MARKERS),
    search_result: searchResultCheck(DOMAIN),
  }),
};
