// MPC-11670: the ONE place that talks to SerpAPI. Every call goes through the recipient wrapper (shared/recipients/outbound.ts), which refuses unless
// the registry entry `serpapi-discovery` exists, is enabled, its flag SERPAPI_DISCOVERY_ENABLED is on, and a consent id is present (post_click).
// The entry is shipped switched OFF, so until Chris turns it on every call here throws FLAG_OFF / DISABLED and sends nothing.
// `sent` declares exactly what leaves: the person's name and city (inside the q parameter). The API key is a secret passed in, never logged.
import { callRecipient } from '../../../shared/recipients/outbound.ts';
import { makeSerpapiSearch } from './searchSerpapi.js';

/** ctx is a RecipientContext (flags, consentId, verifyConsent, log, ...). Returns the `search(query)` port discovery.js expects. */
export function makeRegisteredSerpapiSearch({ apiKey, ctx }) {
  const httpGetJson = async (url) => {
    const res = await callRecipient('serpapi-discovery', { url, init: { method: 'GET' }, sent: ['name', 'city'] }, ctx);
    return res.json();
  };
  return makeSerpapiSearch({ endpoint: 'https://serpapi.com/search.json', apiKey, httpGetJson });
}
