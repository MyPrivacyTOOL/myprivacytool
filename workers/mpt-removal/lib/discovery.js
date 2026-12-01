// MPC-11670: discovery. Find a person's broker listings without them pasting anything, and without scraping broker search forms.
//
//   1. One query per broker per case:  site:<broker-domain> "<full name>" "<city>"   (sent to a search API, never to the broker).
//   2. Fetch each candidate URL that comes back and verify identity on the page itself. A search snippet is NOT evidence.
//   3. A candidate that does not verify is DISCARDED. It is never queued as a listing.
//
// Pure: the search API and the page fetch are injected ports (the browser layer and the API adapter are wired in a later task), so CI
// has no live network. This file never writes to a broker, never submits a form, never solves a challenge.
//
// Ports:
//   search(query)  -> { ok: boolean, results: [{ url, title, snippet }] }          ok:false = the API failed (not "no results")
//   fetchPage(url) -> { status: number, html: string }   or throws / returns status 0 on a network failure
//
// Result states per broker (same words as docs/broker-lookup-contract-mpc-9812.md):
//   listed       at least one candidate passed identity verification
//   not_listed   the search ran, and every candidate that was fetched was read and rejected (or the search returned no candidate).
//                A search index missing a page is NOT proof the person is absent: callers must show this as "not found by search", not "clear".
//   not_checked  the search API failed, or a candidate was blocked / challenged / unreachable and no other candidate verified.
//                A 403, 429, 5xx, a CAPTCHA or any wall is never "not listed".
import { looksLikeWall } from './signals.js';

// How a listing was found. Stored on the case row (removal_tasks.discovery_method).
export const DISCOVERY_METHODS = Object.freeze(['search_api', 'pasted', 'licensed']);
export const DISCOVERY_STATES = Object.freeze(['listed', 'not_listed', 'not_checked']);
// Stable codes only, never free text, so a name or city can not end up in a log line or last_error.
export const NOT_CHECKED_REASONS = Object.freeze(['input_missing', 'search_failed', 'quota_exhausted', 'candidate_blocked', 'candidate_unreachable']);
export const DISCARD_REASONS = Object.freeze(['off_domain', 'not_https', 'duplicate', 'over_candidate_cap', 'not_found', 'name_not_confirmed', 'city_not_confirmed']);

export const MAX_CANDIDATES_PER_BROKER = 5;
export const MIN_TOKEN_LENGTH = 3;

const squash = (s) => String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Name tokens that must ALL be on the page: 3+ characters, lower-cased, accents and punctuation removed. "Jane O'Brien-Lee" -> jane, brien, lee. */
export function nameTokens(fullName) {
  return [...new Set(squash(fullName).split(' ').filter((t) => t.length >= MIN_TOKEN_LENGTH))];
}

const clean = (s) => String(s ?? '').replace(/["\\\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();

/** site:<domain> "<full name>" "<city>". Returns null when the inputs can not make a safe query (no domain, no name token, no city). */
export function buildQuery(domain, person) {
  const d = String(domain ?? '').trim().toLowerCase();
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)) return null;
  const name = clean(person && person.full_name);
  const city = clean(person && person.city);
  if (nameTokens(name).length === 0 || squash(city) === '') return null;
  return `site:${d} "${name}" "${city}"`;
}

// Text of a page with scripts, styles and tags removed, squashed the same way as the needles.
const pageText = (html) => squash(String(html ?? '').replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, ' '));
// Whole-word containment on squashed text, so "ann" is not found inside "joanne" and "springfield" is not found inside "springfieldton".
const hasWord = (hay, needle) => needle !== '' && ` ${hay} `.includes(` ${needle} `);

/**
 * Identity check on a fetched page. Every name token of 3+ characters AND the city must be present. One token is not a match.
 * Returns { ok: true } or { ok: false, reason: 'name_not_confirmed' | 'city_not_confirmed' }.
 */
export function verifyIdentity(html, person) {
  const t = pageText(html);
  const tokens = nameTokens(person && person.full_name);
  if (tokens.length === 0 || !tokens.every((tok) => hasWord(t, tok))) return { ok: false, reason: 'name_not_confirmed' };
  const city = squash(person && person.city);
  if (city === '' || !hasWord(t, city)) return { ok: false, reason: 'city_not_confirmed' };
  return { ok: true };
}

const onDomain = (host, domain) => host === domain || host.endsWith(`.${domain}`);

/** Candidate URLs from search results: https only, on the broker's own domain, de-duplicated, capped. Everything dropped says why (code only). */
export function selectCandidates(results, domain, cap = MAX_CANDIDATES_PER_BROKER) {
  const keep = [];
  const discarded = [];
  const seen = new Set();
  for (const r of Array.isArray(results) ? results : []) {
    let u;
    try { u = new URL(String(r && r.url)); } catch { continue; }
    if (u.protocol !== 'https:') { discarded.push({ url: u.href, reason: 'not_https' }); continue; }
    if (!onDomain(u.hostname.toLowerCase(), domain)) { discarded.push({ url: u.href, reason: 'off_domain' }); continue; }
    u.hash = '';
    if (seen.has(u.href)) { discarded.push({ url: u.href, reason: 'duplicate' }); continue; }
    seen.add(u.href);
    if (keep.length >= cap) { discarded.push({ url: u.href, reason: 'over_candidate_cap' }); continue; }
    keep.push(u.href);
  }
  return { keep, discarded };
}

/**
 * Read ONE candidate page. 'verified' | 'rejected' | 'not_checked'. Never throws.
 *  - 404 / 410: the search index is stale; the page is not a listing -> rejected (not_found)
 *  - 200 + a wall (CAPTCHA, block page, login form) -> not_checked (candidate_blocked). A wall says nothing about the person.
 *  - 403 / 429 / any other non-200, or a thrown fetch -> not_checked. NEVER rejected: a blocked page is not "not listed".
 *  - 200 -> verifyIdentity
 */
export async function checkCandidate(url, person, fetchPage) {
  let res;
  try { res = await fetchPage(url); } catch { return { verdict: 'not_checked', reason: 'candidate_unreachable' }; }
  const status = res && res.status;
  if (status === 404 || status === 410) return { verdict: 'rejected', reason: 'not_found' };
  if (status === 403 || status === 429) return { verdict: 'not_checked', reason: 'candidate_blocked' };
  if (status !== 200 || typeof res.html !== 'string' || res.html === '') return { verdict: 'not_checked', reason: 'candidate_unreachable' };
  if (looksLikeWall(res.html)) return { verdict: 'not_checked', reason: 'candidate_blocked' };
  const v = verifyIdentity(res.html, person);
  return v.ok ? { verdict: 'verified' } : { verdict: 'rejected', reason: v.reason };
}

/**
 * Discover one person's listing(s) on one broker. `broker` is a recipe (or { id, domain }). Never throws.
 * Returns { broker_id, domain, state, method, listings: [{ url, method }], discarded: [{ url, reason }], not_checked_reason }.
 * `listings` holds only verified pages; a discarded candidate never appears there and so can never become a removal case.
 */
export async function discoverBroker({ broker, person, search, fetchPage, maxCandidates = MAX_CANDIDATES_PER_BROKER }) {
  const out = { broker_id: broker && broker.id, domain: broker && broker.domain, state: 'not_checked', method: 'search_api', listings: [], discarded: [], not_checked_reason: null };
  const query = buildQuery(broker && broker.domain, person);
  if (!query) { out.not_checked_reason = 'input_missing'; return out; }

  let found;
  try { found = await search(query); } catch { found = null; }
  if (!found || found.ok !== true || !Array.isArray(found.results)) {
    // A search port may say WHY it did not search: the free-plan budget is used up (never "not listed", never a reason to upgrade).
    out.not_checked_reason = found && found.reason === 'quota_exhausted' ? 'quota_exhausted' : 'search_failed';
    return out;
  }

  const { keep, discarded } = selectCandidates(found.results, broker.domain, maxCandidates);
  out.discarded.push(...discarded);

  let blocked = null;
  for (const url of keep) {
    const c = await checkCandidate(url, person, fetchPage);
    if (c.verdict === 'verified') out.listings.push({ url, method: 'search_api' });
    else if (c.verdict === 'rejected') out.discarded.push({ url, reason: c.reason });
    else blocked = blocked || c.reason;
  }

  if (out.listings.length > 0) { out.state = 'listed'; return out; }
  if (blocked) { out.state = 'not_checked'; out.not_checked_reason = blocked; return out; }
  out.state = 'not_listed';
  return out;
}

/** Discover across brokers, one query per broker, sequentially (the caller owns rate limits). Returns one result per broker, in order. */
export async function discoverCase({ brokers, person, search, fetchPage, maxCandidates }) {
  const results = [];
  for (const broker of brokers) results.push(await discoverBroker({ broker, person, search, fetchPage, maxCandidates }));
  return results;
}

/**
 * The removal_tasks patch for a verified listing: where it is and how it was found. Only for state 'listed'; anything else returns null
 * so a caller can not queue a discarded or unchecked candidate by mistake.
 */
export function listingToCasePatch(result, listing) {
  if (!result || result.state !== 'listed') return null;
  if (!listing || !result.listings.some((l) => l.url === listing.url)) return null;
  if (!DISCOVERY_METHODS.includes(listing.method)) return null;
  return { listing_url: listing.url, discovery_method: listing.method, state: 'found' };
}
