// MPC-11670: SerpAPI adapter for lib/discovery.js. Turns one query into { ok, results: [{ url, title, snippet }] }.
// NOT WIRED: nothing calls this yet, there is no key, and creating the SerpAPI account/key is a held credentials step (docs/HELD_PRS.md).
// Request shape from SerpAPI's own docs (serpapi.com/search-api, read 2026-11-29): GET https://serpapi.com/search.json?engine=google&q=...&api_key=...
// organic_results[] carry link, title, snippet; search_metadata.status is Processing | Success | Error; a failed search has an `error` string.
// The HTTP call is an injected port (httpGetJson) so CI has no network and this file never holds a key. The key is passed in by the caller, is
// never logged, and never appears in a returned value (errors are codes only).
export const SERPAPI_ENDPOINT = 'https://serpapi.com/search.json';
export const SERPAPI_NUM_RESULTS = 10;

export function buildSerpapiUrl(query, apiKey) {
  const u = new URL(SERPAPI_ENDPOINT);
  u.searchParams.set('engine', 'google');
  u.searchParams.set('q', query);
  u.searchParams.set('num', String(SERPAPI_NUM_RESULTS));
  u.searchParams.set('api_key', apiKey);
  return u.href;
}

/** Parse a SerpAPI JSON body. Anything that is not a clear success is ok:false (the caller then reports not_checked/search_failed). */
export function parseSerpapi(body) {
  if (!body || typeof body !== 'object' || body.error) return { ok: false, results: [] };
  const status = body.search_metadata && body.search_metadata.status;
  if (status !== 'Success') return { ok: false, results: [] };
  // No organic_results on a successful search means Google had no result: ok:true with an empty list, not a failure.
  const organic = Array.isArray(body.organic_results) ? body.organic_results : [];
  return { ok: true, results: organic.filter((r) => r && typeof r.link === 'string').map((r) => ({ url: r.link, title: String(r.title ?? ''), snippet: String(r.snippet ?? '') })) };
}

/** Build the `search(query)` port discovery.js expects. Never throws and never returns the key. */
export function makeSerpapiSearch({ apiKey, httpGetJson }) {
  return async (query) => {
    if (!apiKey || typeof httpGetJson !== 'function') return { ok: false, results: [] };
    try { return parseSerpapi(await httpGetJson(buildSerpapiUrl(query, apiKey))); } catch { return { ok: false, results: [] }; }
  };
}
