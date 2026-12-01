// MPC-11670: SerpAPI adapter for lib/discovery.js. Turns one query into { ok, results: [{ url, title, snippet }] }.
// NOT WIRED: nothing calls this yet, there is no key, and creating the SerpAPI account/key is a held credentials step (docs/HELD_PRS.md).
// Request shape from SerpAPI's own docs (its search-api page, read 2026-11-29): GET <endpoint>?engine=google&q=...&api_key=... (no `num`: it is not documented on SerpAPI's search-api page, so we take the default result count)
// The endpoint is passed in by the caller and is NOT written here on purpose: the outbound-host gate (scripts/registry-ci) requires every host
// that receives user data to be a registered recipient (shared/recipients/recipients.json, sent through shared/recipients/outbound.ts).
// Registering SerpAPI is a privacy-owner decision that belongs to the task that wires this adapter. Until then, no host is named in code.
// organic_results[] carry link, title, snippet; search_metadata.status is Processing | Success | Error; a failed search has an `error` string.
// The HTTP call is an injected port (httpGetJson) so CI has no network and this file never holds a key. The key is passed in by the caller, is
// never logged, and never appears in a returned value (errors are codes only).

export function buildSerpapiUrl(endpoint, query, apiKey) {
  const u = new URL(endpoint);
  u.searchParams.set('engine', 'google');
  u.searchParams.set('q', query);
  u.searchParams.set('api_key', apiKey);
  return u.href;
}

/** Parse a SerpAPI JSON body. Anything that is not a clear success is ok:false (the caller then reports not_checked/search_failed). */
export function parseSerpapi(body) {
  if (body && typeof body === 'object' && typeof body.error === 'string' && /out of searches|quota|limit/i.test(body.error)) {
    // Wording is a best guess, not read from SerpAPI's docs; an unrecognised error is still ok:false (search_failed), so the worst case is a wrong reason code.
    return { ok: false, reason: 'quota_exhausted', results: [] };
  }
  if (!body || typeof body !== 'object' || body.error) return { ok: false, results: [] };
  const status = body.search_metadata && body.search_metadata.status;
  if (status !== 'Success') return { ok: false, results: [] };
  // No organic_results on a successful search means Google had no result: ok:true with an empty list, not a failure.
  const organic = Array.isArray(body.organic_results) ? body.organic_results : [];
  return { ok: true, results: organic.filter((r) => r && typeof r.link === 'string').map((r) => ({ url: r.link, title: String(r.title ?? ''), snippet: String(r.snippet ?? '') })) };
}

/** Build the `search(query)` port discovery.js expects. Never throws and never returns the key. */
export function makeSerpapiSearch({ endpoint, apiKey, httpGetJson }) {
  return async (query) => {
    if (!endpoint || !apiKey || typeof httpGetJson !== 'function') return { ok: false, results: [] };
    try { return parseSerpapi(await httpGetJson(buildSerpapiUrl(endpoint, query, apiKey))); } catch { return { ok: false, results: [] }; }
  };
}
