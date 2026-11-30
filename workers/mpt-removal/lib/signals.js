// MPC-11668: the two independent removal signals every recipe's verify() is built from. No network here: both read a `page`
// object the caller assembled (the browser layer fills it in a later task; tests fill it from recorded fixtures):
//   page = { url, status, html, search: { ok, results: [{ url, title, snippet }] } }
// Each check returns 'gone' | 'present' | 'unknown'. 'gone' must be positively shown, never inferred from an empty or blocked page.

const text = (html) => String(html || '').replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').toLowerCase();
const has = (hay, needle) => Boolean(needle) && hay.includes(String(needle).toLowerCase());

// A page that is a wall, not the listing. It tells us nothing about the listing, so it can never count as 'gone'.
const WALL_MARKERS = [/g-recaptcha|h-captcha|cf-turnstile|captcha/i, /access denied|you have been blocked|request blocked|unusual traffic/i, /type="password"/i];
export const looksLikeWall = (html) => WALL_MARKERS.some((re) => re.test(String(html || '')));

const mentionsPerson = (t, person) => has(t, person.full_name) && (has(t, person.city) || has(t, person.state));

/** Page-content signal. goneMarkers: regexes a 200 page shows once the profile is removed (per recipe, from a recorded fixture). */
export function pageContentCheck(goneMarkers) {
  return (page, person) => {
    if (!page || typeof page.status !== 'number') return 'unknown';
    if (page.status === 404 || page.status === 410) return 'gone';
    if (page.status !== 200 || typeof page.html !== 'string' || page.html === '') return 'unknown'; // 403/429/5xx: blocked, not removed
    if (looksLikeWall(page.html)) return 'unknown';
    const t = text(page.html);
    if (mentionsPerson(t, person)) return 'present';
    return goneMarkers.some((re) => re.test(t)) ? 'gone' : 'unknown';
  };
}

/** Search-result signal: a search for the person on this broker's domain no longer returns their listing. */
export function searchResultCheck(domain) {
  return (page, person) => {
    const s = page && page.search;
    // A failed search, and a search that returned nothing at all, tell us nothing: an empty answer is what a rate limit, a block or a broken query looks like too.
    // 'gone' needs a search that WORKED (ok, at least one result) and none of them is the listing.
    if (!s || s.ok !== true || !Array.isArray(s.results) || s.results.length === 0) return 'unknown';
    const onDomain = s.results.filter((r) => {
      try { const h = new URL(r.url).hostname; return h === domain || h.endsWith(`.${domain}`); } catch { return false; }
    });
    const mine = onDomain.some((r) => mentionsPerson(text(`${r.title || ''} ${r.snippet || ''}`), person) || has(String(r.url).toLowerCase(), String(person.full_name || '').toLowerCase().replace(/\s+/g, '-')));
    return mine ? 'present' : 'gone';
  };
}
