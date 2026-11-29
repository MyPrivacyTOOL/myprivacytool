// @vitest-environment node
// MPC-7300: Vitest unit tests for the mpt-leads Worker (all outbound calls stubbed; no network, no secrets).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import worker from './worker.js';
import { createFetchSpy } from '../../shared/recipients/fetch-spy';

const ORIGIN = 'https://myprivacytool.io';
const env = { NOTION_TOKEN: 'n', LEADS_DB_ID: 'abc-def', SUPABASE_SERVICE_ROLE_KEY: 'k', HUBSPOT_TOKEN: 'h', RESEND_API_KEY: 'r', SLACK_BOT_TOKEN: 's' };

let calls;
let handlers;
const ok = (body = {}, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(body), json: async () => body });

beforeEach(() => {
  calls = [];
  handlers = {};
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('fetch', async (url, opts = {}) => {
    const u = String(url);
    calls.push({ url: u, method: opts.method || 'GET', body: opts.body, headers: opts.headers });
    for (const [needle, fn] of Object.entries(handlers)) if (u.includes(needle)) return fn(u, opts);
    if (u.includes('/auth/v1/user')) { // MPC-9914: fake Supabase Auth. "ok:<email>" = confirmed sign-in; "unconfirmed:<email>"; anything else invalid.
      const t = String(opts.headers?.Authorization || '').replace('Bearer ', '');
      if (t.startsWith('ok:')) return ok({ email: t.slice(3), email_confirmed_at: '2026-11-08T00:00:00Z' });
      if (t.startsWith('unconfirmed:')) return ok({ email: t.slice(12) });
      return ok({}, 401);
    }
    if (u.includes('/query')) return ok({ results: [{}, {}], has_more: false });
    return ok({});
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

// MPC-9914: tests send consent by default and, when a riskScore is sent, a confirmed-email Bearer for the body's own email. { auth: null } sends none; { consent: false } omits consent.
async function post(body, { headers = {}, e = env, raw, auth, consent = true } = {}) {
  const waits = [];
  if (!raw && body && typeof body === 'object') {
    if (consent && !('consent' in body)) body = { consent: true, ...body };
    const a = auth === undefined ? (body.riskScore !== undefined && body.email ? 'ok:' + String(body.email).toLowerCase() : null) : auth;
    if (a) headers = { ...headers, Authorization: 'Bearer ' + a };
  }
  const req = new Request('https://x/webhook/leads', {
    method: 'POST',
    headers: raw ? headers : { 'content-type': 'application/json', Origin: ORIGIN, ...headers },
    body: raw ?? JSON.stringify(body),
  });
  const res = await worker.fetch(req, e, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return res;
}
const to = (needle) => calls.filter((c) => c.url.includes(needle));

describe('routing and CORS', () => {
  it('answers OPTIONS preflight with 204 and CORS headers', async () => {
    const res = await worker.fetch(new Request('https://x/', { method: 'OPTIONS', headers: { Origin: 'https://www.myprivacytool.io' } }), env, {});
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://www.myprivacytool.io');
    expect(res.headers.get('Access-Control-Allow-Methods')).toContain('POST');
  });
  it('falls back to the primary origin for unknown origins', async () => {
    const res = await worker.fetch(new Request('https://x/', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } }), env, {});
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
  });
  it('404s non-POST methods', async () => {
    const res = await worker.fetch(new Request('https://x/', { method: 'GET' }), env, {});
    expect(res.status).toBe(404);
  });
});

describe('input handling', () => {
  it('rejects a missing email with 400', async () => {
    const res = await post({ name: 'No Email' });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Email required');
  });
  it('short-circuits watchdog health checks without saving', async () => {
    for (const email of ['x@healthcheck.io', 'watchdog@healthcheck.io']) {
      const res = await post({ email });
      expect((await res.json()).note).toBe('healthcheck');
    }
    expect(calls).toHaveLength(0);
  });
  it('accepts multipart/form-data signups (the landing-page form path)', async () => {
    const fd = new FormData();
    fd.set('email', 'form@user.co'); fd.set('name', 'Form User'); fd.set('phone', '+1 555 0100');
    fd.set('utm_source', 'reddit'); fd.set('consent', 'on'); fd.set('consent_source', 'landing');
    const waits = [];
    const res = await worker.fetch(new Request('https://x/', { method: 'POST', body: fd }), env, { waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
    expect(res.status).toBe(200);
    const props = JSON.parse(to('api.hubapi.com')[0].body).properties;
    expect(props).toMatchObject({ email: 'form@user.co', firstname: 'Form', lastname: 'User', phone: '+1 555 0100', consent_source: 'landing' });
    const notion = JSON.parse(to('api.notion.com/v1/pages')[0].body).properties;
    expect(notion['UTM Source'].rich_text[0].text.content).toBe('reddit');
    expect(notion.Phone.phone_number).toBe('+1 555 0100');
  });
  // MPC-7350: unparsable input is a client error and never echoes the parser message.
  it('returns a generic 400 when the body is not valid JSON', async () => {
    const res = await post(null, { raw: '{not json', headers: { 'content-type': 'application/json' } });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Invalid request' });
  });
});

describe('Notion + enrichment', () => {
  it('writes the lead to Notion with technical metadata from the request', async () => {
    const res = await post({ email: 'a@b.co', name: 'Ann Lee', referrer: 'https://news.ycombinator.com/x' }, {
      headers: { 'CF-Connecting-IP': '1.2.3.4', 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17) Safari/604.1' },
    });
    expect(res.status).toBe(200);
    const p = JSON.parse(to('api.notion.com/v1/pages')[0].body).properties;
    expect(p.Name.title[0].text.content).toBe('Ann Lee');
    expect(p['IP Address']).toBeUndefined();   // MPC-9890: the IP address is no longer written to the Notion lead log
    expect(JSON.stringify(p)).not.toContain('1.2.3.4');
    expect(p.Device.select.name).toBe('Mobile');
    expect(p.OS.rich_text[0].text.content).toBe('iOS');
    expect(p.Browser.rich_text[0].text.content).toBe('Safari');
    expect(p.Referrer.url).toBe('https://news.ycombinator.com/x');
  });
  it('uses the email as the Notion title when no name is given', async () => {
    await post({ email: 'only@email.co' });
    expect(JSON.parse(to('api.notion.com/v1/pages')[0].body).properties.Name.title[0].text.content).toBe('only@email.co');
  });
  it('returns 500 and does not notify when Notion rejects the write', async () => {
    handlers['api.notion.com/v1/pages'] = () => ({ ok: false, status: 500, text: async () => 'notion down' });
    const res = await post({ email: 'a@b.co' });
    expect(res.status).toBe(500);
    expect(to('slack.com')).toHaveLength(0);
  });
  it('pages through Notion to count leads and reports it to Slack', async () => {
    let n = 0;
    handlers['/query'] = () => ok(++n === 1 ? { results: [{}], has_more: false } : n === 2 ? { results: [{}, {}], has_more: true, next_cursor: 'c2' } : { results: [{}], has_more: false });
    await post({ email: 'a@b.co', utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'spring', utm_content: 'ad1' });
    const text = JSON.parse(to('slack.com')[0].body).text;
    expect(text).toContain('Total Leads: 3');
    expect(text).toContain('Google Paid Ad');
    expect(text).toContain('Campaign spring');
    expect(text).toContain('Content: ad1');
  });
  it('tolerates a failing lead count (shows "?")', async () => {
    handlers['/query'] = () => { throw new Error('boom'); };
    const res = await post({ email: 'a@b.co' });
    expect(res.status).toBe(200);
    expect(JSON.parse(to('slack.com')[0].body).text).toContain('Total Leads: ?');
  });
  it('skips Slack when no bot token and defaults the channel when set', async () => {
    await post({ email: 'a@b.co' }, { e: { ...env, SLACK_BOT_TOKEN: undefined } });
    expect(to('slack.com')).toHaveLength(0);
    calls.length = 0;
    await post({ email: 'a@b.co' }, { e: { ...env, SLACK_CHANNEL_ID: 'CUSTOM' } });
    expect(JSON.parse(to('slack.com')[0].body).channel).toBe('CUSTOM');
  });
});

describe.each([
  [{ utm_source: 'reddit' }, 'Reddit'], [{ utm_source: 'x.com' }, 'Twitter / X'], [{ utm_source: 'linkedin' }, 'LinkedIn'],
  [{ utm_source: 'fb' }, 'Facebook'], [{ utm_source: 'ig' }, 'Instagram'], [{ utm_medium: 'email' }, 'Email'],
  [{ utm_medium: 'organic' }, 'Google Organic'], [{ utm_source: 'partner', utm_medium: 'banner' }, 'partner / banner'],
  [{ referrer: 'https://www.google.com/' }, 'Google (no UTM)'], [{ referrer: 'https://reddit.com/r/privacy' }, 'Reddit (no UTM)'],
  [{ referrer: 'https://t.co/abc' }, 'Twitter (no UTM)'], [{ referrer: 'https://www.linkedin.com/' }, 'LinkedIn (no UTM)'],
  [{ referrer: 'https://example.org/p' }, 'example.org'], [{ referrer: 'not a url' }, 'Direct / Unknown'], [{}, 'Direct / Unknown'],
])('traffic source inference %j', (params, expected) => {
  it(`labels the lead "${expected}"`, async () => {
    await post({ email: 'a@b.co', ...params });
    expect(JSON.parse(to('slack.com')[0].body).text).toContain(expected);
  });
});

describe.each([
  ['Mozilla/5.0 (Windows NT 10.0) Chrome/120 Edg/120', 'Edge', 'Windows', 'Desktop'],
  ['Mozilla/5.0 (Windows NT 10.0) Chrome/120 OPR/100', 'Opera', 'Windows', 'Desktop'],
  ['Mozilla/5.0 (Macintosh; Intel Mac OS X 14) Chrome/120', 'Chrome', 'macOS', 'Desktop'],
  ['Mozilla/5.0 (X11; Linux x86_64; rv:120) Firefox/120', 'Firefox', 'Linux', 'Desktop'],
  ['Mozilla/5.0 (iPad; CPU OS 17) Safari/604.1', 'Safari', 'iOS', 'Tablet'],
  ['Mozilla/5.0 (Linux; Android 14; Pixel) Chrome/120 Mobile', 'Chrome', 'Android', 'Mobile'],
  ['Mozilla/5.0 (Linux; Android 13; SM-T) Chrome/120', 'Chrome', 'Android', 'Desktop'],
  ['Mozilla/5.0 (Linux; Android 13) Tablet Chrome/120', 'Chrome', 'Android', 'Tablet'],
  ['Mozilla/5.0 (X11; CrOS x86_64) Chrome/120', 'Chrome', 'ChromeOS', 'Desktop'],
  ['Mozilla/4.0 (compatible; MSIE 8.0; Windows NT 6.1; Trident/4.0)', 'IE', 'Windows', 'Desktop'],
  ['curl/8.0', 'Other', 'Other', 'Desktop'],
])('user agent %s', (ua, browser, os, device) => {
  it('is parsed', async () => {
    await post({ email: 'a@b.co' }, { headers: { 'user-agent': ua } });
    const p = JSON.parse(to('api.notion.com/v1/pages')[0].body).properties;
    expect([p.Browser?.rich_text[0].text.content, p.OS?.rich_text[0].text.content, p.Device.select.name]).toEqual([browser, os, device]);
  });
});

describe('HubSpot sync', () => {
  it('PATCHes the existing contact when HubSpot answers 409', async () => {
    handlers['api.hubapi.com/crm/v3/objects/contacts'] = (_u, o) =>
      o.method === 'POST' ? ok({ message: 'Contact already exists. Existing ID: 4242' }, 409) : ok({});
    await post({ email: 'dup@b.co', name: 'Dup' });
    const patch = calls.find((c) => c.method === 'PATCH');
    expect(patch.url).toMatch(/contacts\/4242$/);
  });
  it('does nothing further on a 409 without an ID, and survives network errors', async () => {
    handlers['api.hubapi.com'] = () => ok({ message: 'nope' }, 409);
    expect((await post({ email: 'dup@b.co' })).status).toBe(200);
    handlers['api.hubapi.com'] = () => { throw new Error('offline'); };
    expect((await post({ email: 'dup@b.co' })).status).toBe(200);
  });
  it('skips HubSpot without a token', async () => {
    await post({ email: 'a@b.co' }, { e: { ...env, HUBSPOT_TOKEN: undefined } });
    expect(to('hubapi')).toHaveLength(0);
  });
});

describe('confirmation email', () => {
  it('sends via Resend with a personalised greeting', async () => {
    await post({ email: 'a@b.co', name: 'Zed Q' });
    const body = JSON.parse(to('api.resend.com')[0].body);
    expect(body.to).toEqual(['a@b.co']);
    expect(body.subject).toContain('Zed');
    expect(body.html).toContain('Hi Zed');
  });
  it('greets "there" with no name', async () => {
    await post({ email: 'a@b.co' });
    expect(JSON.parse(to('api.resend.com')[0].body).html).toContain('Hi there');
  });
  it('is skipped when the scan-report Worker owns confirmations, or no key is set', async () => {
    await post({ email: 'a@b.co' }, { e: { ...env, CONFIRMATION_OWNER: 'scan-report' } });
    await post({ email: 'a@b.co' }, { e: { ...env, RESEND_API_KEY: undefined } });
    expect(to('api.resend.com')).toHaveLength(0);
  });
});

describe('Supabase engagement + baseline', () => {
  it('uses SUPABASE_URL when provided', async () => {
    await post({ email: 'a@b.co', riskScore: 10 }, { e: { ...env, SUPABASE_URL: 'https://custom.supabase.co' } });
    expect(to('custom.supabase.co/rest/v1/mpt_user_engagement')).toHaveLength(1);
  });
  // CK-11575: a non-production run that forgot SUPABASE_URL must never reach the production project.
  it('never falls back to the production project outside production', async () => {
    for (const ENVIRONMENT of ['development', 'staging', 'anything-else']) {
      calls.length = 0;
      const json = await (await post({ email: 'a@b.co' }, { e: { ...env, ENVIRONMENT } })).json();
      expect(calls.filter((c) => c.url.includes('supabase.co'))).toHaveLength(0);
      expect(json.engagement_recorded).toBe(false);
      // a scored request needs the Supabase sign-in check, which cannot run without a URL: rejected (401), nothing written, still no Supabase call.
      calls.length = 0;
      expect((await post({ email: 'a@b.co', riskScore: 10 }, { e: { ...env, ENVIRONMENT } })).status).toBe(401);
      expect(calls.filter((c) => c.url.includes('supabase.co'))).toHaveLength(0);
    }
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('SUPABASE_URL is required when ENVIRONMENT=development'));
  });
  // CK-11624: the staging Worker has no Notion token. It must still answer 200 and write Supabase, without touching Notion.
  it('a non-production run without NOTION_TOKEN skips Notion and still records engagement', async () => {
    const e = { ...env, NOTION_TOKEN: undefined, ENVIRONMENT: 'staging', SUPABASE_URL: 'https://nonprod.supabase.co' };
    const res = await post({ email: 'a@b.co' }, { e });
    expect(res.status).toBe(200);
    expect((await res.json()).engagement_recorded).toBe(true);
    expect(to('api.notion.com')).toHaveLength(0);
    expect(to('nonprod.supabase.co/rest/v1/mpt_user_engagement')).toHaveLength(1);
  });
  it('production (ENVIRONMENT unset) still calls Notion even with no token, and non-production WITH a token still writes to Notion', async () => {
    await post({ email: 'a@b.co' }, { e: { ...env, NOTION_TOKEN: undefined } });
    expect(to('api.notion.com/v1/pages')).toHaveLength(1);
    calls.length = 0;
    await post({ email: 'a@b.co' }, { e: { ...env, ENVIRONMENT: 'staging', SUPABASE_URL: 'https://nonprod.supabase.co' } });
    expect(to('api.notion.com/v1/pages')).toHaveLength(1);
  });
  it('keeps the production fallback when ENVIRONMENT is unset or production', async () => {
    for (const e of [env, { ...env, ENVIRONMENT: 'production' }, { ...env, ENVIRONMENT: ' Production ' }]) {
      calls.length = 0;
      await post({ email: 'a@b.co' }, { e });
      expect(to('xmdmkumwxpgahmlweuug.supabase.co/rest/v1/mpt_user_engagement')).toHaveLength(1);
    }
  });
  it('uses an explicit SUPABASE_URL in a non-production environment', async () => {
    await post({ email: 'a@b.co' }, { e: { ...env, ENVIRONMENT: 'staging', SUPABASE_URL: 'https://nonprod.supabase.co' } });
    expect(to('nonprod.supabase.co/rest/v1/mpt_user_engagement')).toHaveLength(1);
    expect(to('xmdmkumwxpgahmlweuug')).toHaveLength(0);
  });
  it('reports engagement_recorded so a lead that missed the database is visible (MPC-7616)', async () => {
    expect((await (await post({ email: 'a@b.co', riskScore: 10 })).json()).engagement_recorded).toBe(true);
    handlers['mpt_user_engagement'] = () => ({ ok: false, status: 401, text: async () => 'bad key' });
    const json = await (await post({ email: 'a@b.co', riskScore: 10 })).json();
    expect(json).toMatchObject({ success: true, engagement_recorded: false });
    expect((await (await post({ email: 'a@b.co' }, { e: { ...env, SUPABASE_SERVICE_ROLE_KEY: undefined } })).json()).engagement_recorded).toBe(false);
  });
  it('survives a thrown Supabase error', async () => {
    handlers['mpt_user_engagement'] = () => { throw new Error('dns'); };
    expect((await post({ email: 'a@b.co' })).status).toBe(200);
  });
  it('returns the stored baseline and delta on a re-scan', async () => {
    handlers['mpt_score_baselines'] = (_u, o) => (o?.method === 'POST' ? ok([], 201) : ok([{ overall_score: 60, created_at: '2026-10-01T00:00:00Z' }]));
    const json = await (await post({ email: 'a@b.co', riskScore: 45.4, categoryScores: [1, 2] })).json();
    expect(json.baseline).toMatchObject({ is_first: false, overall_score: 60, delta: -15 });
  });
  it('drops the baseline when Supabase insert/select fails or returns nothing', async () => {
    handlers['mpt_score_baselines'] = () => ({ ok: false, status: 500, text: async () => 'x' });
    expect((await (await post({ email: 'a@b.co', riskScore: 40 })).json()).baseline).toBeUndefined();
    handlers['mpt_score_baselines'] = (_u, o) => (o?.method === 'POST' ? ok([], 201) : { ok: false, status: 500 });
    expect((await (await post({ email: 'a@b.co', riskScore: 40 })).json()).baseline).toBeUndefined();
    handlers['mpt_score_baselines'] = (_u, o) => (o?.method === 'POST' ? ok([], 201) : ok([]));
    expect((await (await post({ email: 'a@b.co', riskScore: 40 })).json()).baseline).toBeUndefined();
    handlers['mpt_score_baselines'] = () => { throw new Error('net'); };
    expect((await post({ email: 'a@b.co', riskScore: 40 })).status).toBe(200);
  });
  it('rejects non-numeric and blank scores', async () => {
    for (const riskScore of ['abc', '', -1]) {
      calls.length = 0;
      await post({ email: 'a@b.co', riskScore });
      expect(to('mpt_score_baselines')).toHaveLength(0);
    }
  });
});

describe('consent', () => {
  const props = () => JSON.parse(to('api.hubapi.com')[0].body).properties;
  it.each([[true], ['true'], ['on']])('treats %j as explicit consent', async (consent) => {
    await post({ email: 'a@b.co', consent });
    expect(props().consent_source).toBe('landing_page');
  });
  // MPC-9914 (EXT-03): without consent the request is refused with an honest 400 BEFORE anything is written or sent.
  it.each([[false], ['false'], [undefined], ['yes']])('%j is not consent: 400, nothing written to any recipient', async (consent) => {
    const res = await post({ email: 'a@b.co', name: 'N', riskScore: 10, consent }, { consent: false });
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toBe('Consent required');
    expect(json.message).toMatch(/not saved anything/);
    expect(calls).toHaveLength(0);
  });
  it('a missing consent field is refused too, even with a failing bot check (no siteverify call, no writes)', async () => {
    const res = await post({ email: 'a@b.co', 'cf-turnstile-response': 'x' }, { consent: false });
    expect(res.status).toBe(400);
    expect(calls).toHaveLength(0);
  });
  it('form-encoded posts without consent are refused as well', async () => {
    const fd = new FormData(); fd.set('email', 'f@f.co');
    const res = await post(null, { raw: fd, headers: { Origin: ORIGIN } });
    expect(res.status).toBe(400);
    expect(calls).toHaveLength(0);
  });
});

// MPC-9914 (EXT-03): a baseline belongs to a proved email. The SHA-256 of an address is a key, never authentication.
describe('baseline ownership', () => {
  const nothingWritten = () => calls.filter((c) => !c.url.includes('/auth/v1/user'));
  it('riskScore with no Bearer: 401 and nothing written (no lead, no engagement, no baseline)', async () => {
    const res = await post({ email: 'v@v.co', riskScore: 10 }, { auth: null });
    expect(res.status).toBe(401);
    expect(nothingWritten()).toHaveLength(0);
  });
  it('an invalid or unconfirmed Bearer: 401, nothing written', async () => {
    for (const auth of ['garbage', 'unconfirmed:v@v.co']) {
      calls = [];
      expect((await post({ email: 'v@v.co', riskScore: 10 }, { auth })).status).toBe(401);
      expect(nothingWritten()).toHaveLength(0);
    }
  });
  it("someone else's valid sign-in cannot touch the victim's baseline: 403, nothing written", async () => {
    const res = await post({ email: 'victim@v.co', riskScore: 10 }, { auth: 'ok:attacker@v.co' });
    expect(res.status).toBe(403);
    expect(nothingWritten()).toHaveLength(0);
    expect(to('mpt_score_baselines')).toHaveLength(0);
  });
  it('the confirmed owner (any letter case) writes and reads their baseline', async () => {
    handlers['mpt_score_baselines'] = (u, o) => ok(o.method === 'POST' ? [{ overall_score: 10, created_at: '2026-11-08T00:00:00Z' }] : []);
    const res = await post({ email: 'Own@V.co', riskScore: 10 }, { auth: 'ok:own@v.co' });
    expect(res.status).toBe(200);
    expect((await res.json()).baseline.is_first).toBe(true);
  });
  it('a consented lead with no riskScore needs no sign-in and gets no baseline', async () => {
    const res = await post({ email: 'plain@v.co' });
    expect(res.status).toBe(200);
    expect(to('mpt_score_baselines')).toHaveLength(0);
  });
});

// MPC-8689 pilot: GET /whoami-extra, the edge data behind the extra web hexagons.
describe('GET /whoami-extra', () => {
  const get = (path, { origin = ORIGIN, cf, ip = '203.0.113.7', e = env } = {}) => {
    const headers = { 'CF-Connecting-IP': ip };
    if (origin) headers.Origin = origin;
    const req = new Request(`https://x${path}`, { method: 'GET', headers });
    if (cf) Object.defineProperty(req, 'cf', { value: cf });
    return worker.fetch(req, e, {});
  };
  const cf = { postalCode: 'SW1A', metroCode: '826', timezone: 'Europe/London', clientTcpRtt: 12, colo: 'LHR', asn: 64500, asOrganization: 'Example ISP', tlsClientCiphersSha1: 'abc', tlsClientExtensionsSha1: 'def', tlsClientHelloLength: '508', httpProtocol: 'HTTP/2', isEUCountry: '1', continent: 'EU', regionCode: 'ENG' };

  it('returns the edge fields, never the IP, and the server time', async () => {
    const res = await get('/whoami-extra', { cf });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = await res.json();
    expect(body).toMatchObject({ postal_code: 'SW1A', metro_code: '826', timezone: 'Europe/London', tcp_rtt_ms: 12, colo: 'LHR', asn: 64500, org: 'Example ISP', tls_ciphers_sha1: 'abc', tls_hello_length: 508, http_protocol: 'HTTP/2', is_eu: true, continent: 'EU', region_code: 'ENG' });
    expect(typeof body.now).toBe('number');
    expect(JSON.stringify(body)).not.toContain('203.0.113.7');
  });
  it('returns empty values (never invented ones) when Cloudflare supplies nothing, and makes no outbound request', async () => {
    const body = await (await get('/whoami-extra')).json();
    expect(body).toMatchObject({ postal_code: '', timezone: '', tcp_rtt_ms: null, asn: null, org: '', is_eu: null, http_protocol: '' });
    expect(calls).toEqual([]);
  });
  it('refuses a foreign browser origin and is rate limited like /whoami; /whoami is unchanged', async () => {
    expect((await get('/whoami-extra', { origin: 'https://evil.example', cf })).status).toBe(403);
    const limited = { ...env, RATE_LIMITER: { limit: async () => ({ success: false }) } };
    expect((await get('/whoami-extra', { e: limited })).status).toBe(429);
    expect(Object.keys(await (await get('/whoami', { cf })).json()).sort()).toEqual(['city', 'country_name', 'ip', 'latitude', 'longitude', 'org', 'region']);
  });
});

// MPC-7350: GET /whoami returns the visitor's IP and approximate location from Cloudflare request data,
// so the browser does not need third-party lookup services (ipify, ipapi.co).
describe('GET /whoami', () => {
  const get = (path, { origin = ORIGIN, cf, ip = '203.0.113.7', e = env } = {}) => {
    const headers = { 'CF-Connecting-IP': ip };
    if (origin) headers.Origin = origin;
    const req = new Request(`https://x${path}`, { method: 'GET', headers });
    if (cf) Object.defineProperty(req, 'cf', { value: cf });
    return worker.fetch(req, e, {});
  };
  const cf = { country: 'GB', city: 'London', region: 'England', latitude: '51.5', longitude: '-0.12', asOrganization: 'Example ISP' };

  it('returns IP and location fields in the shape the front end expects', async () => {
    const res = await get('/whoami', { cf });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(await res.json()).toEqual({
      ip: '203.0.113.7', city: 'London', region: 'England', country_name: 'United Kingdom',
      latitude: 51.5, longitude: -0.12, org: 'Example ISP',
    });
  });

  it('reports the rate-limiter state in X-RateLimit-State (absent, ok, error)', async () => {
    expect((await get('/whoami')).headers.get('x-ratelimit-state')).toBe('absent');
    const ok = { ...env, RATE_LIMITER: { limit: async () => ({ success: true }) } };
    expect((await get('/whoami', { e: ok })).headers.get('x-ratelimit-state')).toBe('ok');
    const bad = { ...env, RATE_LIMITER: { limit: async () => { throw new Error('boom'); } } };
    expect((await get('/whoami', { e: bad })).headers.get('x-ratelimit-state')).toBe('error');
  });

  it('returns empty strings and zeros when Cloudflare supplies no location', async () => {
    const res = await get('/whoami');
    expect(await res.json()).toEqual({ ip: '203.0.113.7', city: '', region: '', country_name: '', latitude: 0, longitude: 0, org: '' });
  });

  it('makes no outbound request (no third-party lookup)', async () => {
    await get('/whoami', { cf });
    expect(calls).toEqual([]);
  });

  it('refuses a foreign browser origin', async () => {
    const res = await get('/whoami', { origin: 'https://evil.example', cf });
    expect(res.status).toBe(403);
  });

  it('is rate limited like the POST route', async () => {
    const limited = { ...env, RATE_LIMITER: { limit: async () => ({ success: false }) } };
    expect((await get('/whoami', { cf, e: limited })).status).toBe(429);
  });

  it('leaves every other GET path as 404', async () => {
    expect((await get('/anything-else')).status).toBe(404);
    expect((await get('/')).status).toBe(404);
  });
});

// MPC-9885: every outbound call of this Worker is registered, enabled, and reaches the recipient it should.
describe('recipient wrapper (fetch-spy)', () => {
  const full = { ...env, TURNSTILE_SECRET_KEY: 't', HUNTER_API_KEY: 'hk', SUPABASE_URL: 'https://x.supabase.co' };
  const spyFor = () => createFetchSpy({
    respond: (url) => {
      if (url.includes('turnstile')) return new Response(JSON.stringify({ success: true, hostname: 'myprivacytool.io' }), { status: 200 });
      if (url.includes('/auth/v1/user')) return new Response(JSON.stringify({ email: 'ciso@acme.com', email_confirmed_at: '2026-11-08T00:00:00Z' }), { status: 200 });   // MPC-9914: the baseline needs a proved email
      if (url.includes('mpt_score_baselines')) return new Response('[]', { status: 201 });
      if (url.includes('/query')) return new Response(JSON.stringify({ results: [], has_more: false }), { status: 200 });
      return new Response('{}', { status: 200 });
    },
  });
  it('lead submit reaches turnstile, supabase, notion, slack, hubspot, hunter and resend only', async () => {
    const spy = spyFor();
    vi.stubGlobal('fetch', spy.fetch);
    await post({ email: 'ciso@acme.com', name: 'A B', riskScore: 40, 'cf-turnstile-response': 'tok' }, { e: full });
    // the spy names the first registry entry that owns a host; *.supabase.co is shared by several keys, so fold them into 'supabase'.
    expect([...new Set(spy.calls.map((c) => (c.host.endsWith('.supabase.co') ? 'supabase' : c.recipient)))].sort()).toEqual(['cloudflare-turnstile', 'hubspot', 'hunter', 'notion', 'resend', 'slack', 'supabase']);
    spy.assertAllRegistered();
  });
  it('the cron sweep and the retention purge reach only hubspot / hunter / notion', async () => {
    const spy = createFetchSpy({ respond: (url) => new Response(JSON.stringify(url.includes('contacts/search') ? { results: [{ id: '1', properties: { email: 'a@acme.com' } }] } : { results: [{ id: 'p' }] }), { status: 200 }) });
    vi.stubGlobal('fetch', spy.fetch);
    await worker.scheduled({ scheduledTime: Date.UTC(2026, 10, 8, 19, 1) }, { ...full }, { waitUntil: (p) => p });
    await new Promise((r) => setTimeout(r, 20));
    const keys = new Set(spy.calls.map((c) => c.recipient));
    expect(keys.has('hubspot')).toBe(true);
    // 'visit-log' is the spy's name for any *.supabase.co host (first registry owner of the pattern): the Business-queue sweep (MPC-9825) reads and writes Supabase.
    for (const k of keys) expect(['hubspot', 'hunter', 'notion', 'slack', 'visit-log']).toContain(k);
    spy.assertAllRegistered();
  });
  it('no Hunter key: the Hunter recipient is never called (flag HUNTER_API_KEY)', async () => {
    const spy = spyFor();
    vi.stubGlobal('fetch', spy.fetch);
    const { HUNTER_API_KEY, ...noHunter } = full;
    await post({ email: 'ciso@acme.com' }, { e: noHunter });
    expect(spy.calls.some((c) => c.recipient === 'hunter')).toBe(false);
    spy.assertAllRegistered();
  });
});
