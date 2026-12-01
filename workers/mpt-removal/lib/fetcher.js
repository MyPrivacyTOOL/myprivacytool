// MPC-11671: the page fetcher the cron needs: for one due case, gather what the recipe's verify() reads. It COMPOSES two injected ports and decides nothing about
// money, consent or the network, so it cannot widen either:
//   browser.fetchListing(url) -> { status, html, screenshot }    the browser layer (Browser Run, MPC-11666). Not provisioned yet; nothing here creates it.
//   search(query)             -> { ok, results }                  a search already gated by whoever built it: the registered SerpAPI recipient (flag, consent), the Free-plan
//                                                                  budget (lib/budget.js, hard stop at 200 of 250 a month) and the case's authorisation (lib/consent.js).
//                                                                  An out-of-budget, unconsented or failed search must come back { ok: false }: the search signal is then `unknown`, never `gone`.
// The broker page is fetched ONLY on the recipe's own domain over https, never another host, and one request per check (rate limits: scheduled.js).
// Anything that goes wrong is thrown as a CODE (never page text, a URL or a name); runDueRechecks() records it as an `unknown` check and moves on.

import { RECIPES } from '../recipes/index.js';
import { personFromCase } from './subject.js';
import { buildQuery } from './discovery.js';

export class FetchError extends Error {
  constructor(code) {
    super(code);
    this.name = 'FetchError';
    this.code = code;
  }
}

const onDomain = (urlString, domain) => {
  try {
    const u = new URL(urlString);
    return u.protocol === 'https:' && (u.hostname === domain || u.hostname.endsWith(`.${domain}`));
  } catch {
    return false;
  }
};

const toBytes = (v) => (v === undefined || v === null ? null : v);

/**
 * @param {{ browser: { fetchListing: Function }, search: Function, recipes?: object }} ports
 * @returns {(c: object) => Promise<{ page: object, person: object, artifacts: object[] }>}  the `fetchPage` port runDueRechecks() takes.
 */
export function makeFetchPage({ browser, search, recipes = RECIPES }) {
  if (!browser || typeof browser.fetchListing !== 'function') throw new TypeError('makeFetchPage needs a browser with fetchListing()');
  if (typeof search !== 'function') throw new TypeError('makeFetchPage needs a search function');
  return async function fetchPage(c) {
    const recipe = recipes[c?.recipe_id];
    if (!recipe) throw new FetchError('recipe_not_registered');
    const person = personFromCase(c);
    if (!person) throw new FetchError('no_subject'); // MPC-11667h: no name is stored on a case, so this is every case today: the check comes back unknown and a human decides after three
    if (!onDomain(c.listing_url, recipe.domain)) throw new FetchError('off_domain');

    let shot;
    try {
      shot = await browser.fetchListing(c.listing_url);
    } catch {
      throw new FetchError('browser_failed');
    }
    if (!shot || typeof shot.status !== 'number') throw new FetchError('browser_failed');

    // The second signal. Never throws: a search that is refused, over budget or broken is an unknown signal, not a failed check.
    let found = { ok: false, results: [] };
    const query = buildQuery(recipe.domain, person);
    if (query) {
      try {
        const r = await search(query);
        if (r && r.ok === true && Array.isArray(r.results)) found = r;
      } catch {
        /* stays { ok: false } */
      }
    }

    return {
      page: { url: c.listing_url, status: shot.status, html: typeof shot.html === 'string' ? shot.html : '', search: found },
      person,
      artifacts: [
        { phase: 'after', artifact: 'screenshot', bytes: toBytes(shot.screenshot), httpStatus: shot.status },
        { phase: 'after', artifact: 'html', bytes: typeof shot.html === 'string' ? shot.html : null, httpStatus: shot.status },
      ],
    };
  };
}
