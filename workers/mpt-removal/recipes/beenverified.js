// MPC-11668: BeenVerified. Source: src/data/optOutGuides.json (slug "beenverified", lastVerified 2026-09-30): search by name + state,
// pick the record, enter an email, complete a CAPTCHA, then click "Verify Opt-Out" in the email. The guide also warns the site
// rejects VPN/proxy networks ("Access denied"), and we do not rotate proxies, so a block is a hand-off, not something to defeat.
// CAPTCHA => submit is a human step today. verify() and the confirmation email are the automatable parts.
import { evaluateRemoval } from '../lib/recipe.js';
import { pageContentCheck, searchResultCheck } from '../lib/signals.js';
import { stopForHuman } from '../lib/run.js';

const DOMAIN = 'beenverified.com';
// UNVERIFIED placeholder: replace with the wording of a real removed-record page recorded by the spike / pilot.
const GONE_MARKERS = [/record (was )?not found/, /no longer (available|listed)/];

export const beenverified = {
  id: 'beenverified',
  version: 1,
  name: 'BeenVerified',
  domain: DOMAIN,
  optOutUrl: 'https://www.beenverified.com/app/optout/search',
  requiredFields: ['full_name', 'city', 'state', 'email', 'listing_url'],
  removalSignals: ['page_content', 'search_result'],
  needsHuman: ['captcha'],
  rateLimitPerHour: 6,
  confirmEmail: { from: 'beenverified.com', subject: /verify|opt-?out/i },
  submit: async () => stopForHuman('captcha'),
  verify: (page, person) => evaluateRemoval(page, person, {
    page_content: pageContentCheck(GONE_MARKERS),
    search_result: searchResultCheck(DOMAIN),
  }),
};
