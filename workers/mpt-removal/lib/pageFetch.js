// MPC-11670: reads ONE public broker page that a search returned, for lib/discovery.js (`fetchPage(url) -> { status, html }`). Plain HTTP GET only.
// Rules: goes through the recipient wrapper (key `broker-listing-page`, user_supplied: https only, no private or internal addresses, no redirect to a new host,
// 1.5 MB cap with truncation, time cap), carries nothing about the person (`sent` is empty: just the page address), no cookies, an honest user agent.
// No CAPTCHA solving, no login, no proxy rotation, no browser fingerprinting. A wall, a block or a redirect comes back as a status and discovery.js reports not_checked.
// The registry entry ships OFF (enabled false, flag BROKER_PAGE_FETCH_ENABLED), so until Chris switches it on every call throws a RecipientError and sends nothing.
import { callRecipient } from '../../../shared/recipients/outbound.ts';

export const PAGE_UA = 'Mozilla/5.0 (compatible; MyPrivacyTOOL-page-check)'; // the same honest token the existing listing check sends
export const PAGE_MAX_BYTES = 1_500_000;
export const PAGE_TIMEOUT_MS = 8000;

/** ctx is a RecipientContext (flags, consentId, verifyConsent, log, fetchImpl for tests). Returns the `fetchPage` port discovery.js expects. */
export function makeRegisteredPageFetcher({ ctx }) {
  return async (url) => {
    const res = await callRecipient('broker-listing-page', {
      url,
      init: { method: 'GET', redirect: 'manual', headers: { Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9', 'User-Agent': PAGE_UA } },
      sent: [],
    }, { maxBytes: PAGE_MAX_BYTES, timeoutMs: PAGE_TIMEOUT_MS, ...ctx });
    // The wrapper follows redirects within the same site (a few hops) and throws REDIRECT_BLOCKED for any other redirect; discovery.js then reports not_checked.
    return { status: res.status, html: await res.text() };
  };
}
