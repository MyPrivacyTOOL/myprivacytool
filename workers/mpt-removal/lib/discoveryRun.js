// MPC-11670: runs discovery for ONE case, behind the two guards that matter before anything is sent to a third party:
//   1. consent: the person signed an authorisation covering discovery (lib/consent.js). No consent = refused, and NO search is made.
//   2. budget: the SerpAPI Free-plan budget (lib/budget.js). Spent = quota_exhausted (not_checked) for the rest, never "not listed".
// Everything else (search, page fetch) is an injected port, so nothing here touches the network and CI needs no key.
// Candidate pages are verified by lib/discovery.js; only a verified listing produces a case patch (state 'found').
import { discoverCase, listingToCasePatch } from './discovery.js';
import { hasDiscoveryConsent } from './consent.js';

/**
 * @returns {{ ok: false, refused: 'consent_missing' } | { ok: true, results: object[], patches: object[] }}
 * patches: one removal_tasks patch per verified listing, { listing_url, discovery_method, state: 'found' }.
 */
export async function runDiscovery({ caseId, person, authorisations, brokers, search, fetchPage, budget }) {
  if (!hasDiscoveryConsent(authorisations, caseId)) return { ok: false, refused: 'consent_missing' };
  const budgeted = async (query) => {
    if (!(await budget.reserve())) return { ok: false, reason: 'quota_exhausted', results: [] };
    return search(query);
  };
  const results = await discoverCase({ brokers, person, search: budgeted, fetchPage });
  const patches = [];
  for (const r of results) for (const l of r.listings) { const p = listingToCasePatch(r, l); if (p) patches.push(p); }
  return { ok: true, results, patches };
}
