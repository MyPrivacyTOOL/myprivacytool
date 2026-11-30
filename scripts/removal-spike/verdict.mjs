// MPC-11665 spike: pure functions that turn a fetched page into a machine verdict. No browser, no network.
// Throwaway proof of concept (feature F4). Rule: a CAPTCHA, login wall or ID upload is `blocked`, never something to get past.

export const VERDICTS = ['listed', 'removed', 'blocked', 'unknown'];

const BLOCK_SIGNALS = [
  { kind: 'captcha', re: /g-recaptcha|recaptcha\/api|hcaptcha|h-captcha|cf-turnstile|challenges\.cloudflare\.com|i['’]m not a robot|verify you are (a )?human/i },
  { kind: 'login_wall', re: /type=["']password["']|sign in to continue|log in to continue|please (log|sign) in/i },
  { kind: 'id_upload', re: /type=["']file["']|upload (a |your )?(government|photo|id\b|identification)/i },
  { kind: 'access_denied', re: /access denied|attention required|you have been blocked|unusual traffic/i },
];
const BLOCK_STATUSES = new Set([401, 403, 429, 503]);
const GONE_TEXT = /no longer (available|listed)|profile (was |has been )?(not found|removed)|page (was |could )?not (be )?found|no results? found|has been removed/i;

export function visibleText(html) {
  return String(html ?? '')
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** @returns {{blocked: boolean, kinds: string[]}} */
export function detectBlock({ status, html }) {
  const kinds = [];
  if (BLOCK_STATUSES.has(status)) kinds.push(`http_${status}`);
  const raw = String(html ?? '');
  for (const { kind, re } of BLOCK_SIGNALS) if (re.test(raw)) kinds.push(kind);
  return { blocked: kinds.length > 0, kinds };
}

/**
 * Classify a fetched listing page.
 * Single-signal on purpose (one fetch): `removed` here means "gone on this one fetch", not "confirmed removed".
 * The build spec wants two independent signals before a production `removed`; the spike does not have the second.
 * @param {{status: number, html: string, identifiers: string[]}} page
 * @returns {{verdict: 'listed'|'removed'|'blocked'|'unknown', reasons: string[]}}
 */
export function classifyListing({ status, html, identifiers }) {
  const block = detectBlock({ status, html });
  if (block.blocked) return { verdict: 'blocked', reasons: block.kinds };
  if (status === 404 || status === 410) return { verdict: 'removed', reasons: [`http_${status}`] };
  const text = visibleText(html).toLowerCase();
  const needles = (identifiers ?? []).map((s) => String(s).trim().toLowerCase()).filter(Boolean);
  if (needles.length === 0) return { verdict: 'unknown', reasons: ['no_identifiers_supplied'] };
  const present = needles.filter((n) => text.includes(n));
  if (status === 200 && present.length === needles.length) return { verdict: 'listed', reasons: ['all_identifiers_present'] };
  if (status === 200 && present.length === 0 && GONE_TEXT.test(text)) return { verdict: 'removed', reasons: ['gone_text_and_no_identifiers'] };
  if (status === 200 && present.length === 0) return { verdict: 'unknown', reasons: ['identifiers_absent_no_gone_text'] };
  return { verdict: 'unknown', reasons: [`status_${status}`, `identifiers_${present.length}_of_${needles.length}`] };
}

/** Does the submit-result page say an email confirmation is required? Observation of page text only. */
export function mentionsEmailConfirmation(html) {
  return /check your (e-?mail|inbox)|confirmation (e-?mail|link)|verify your e-?mail|click the link/i.test(visibleText(html));
}

/**
 * Two readings of ONE fetch: the HTTP status and the page content. They are NOT independent signals (same response),
 * so `agreed` is weaker than the build spec's two-signal rule, which needs a second, separate check (search absence,
 * or a second fetch). The spike is limited to one fetch and may not scrape Spokeo's search, so it cannot do better.
 * @returns {{http: 'present'|'gone'|'blocked'|'other', content: 'present'|'gone'|'blocked'|'unknown', agreed: boolean, independent: false}}
 */
export function readSignals({ status, html, identifiers }) {
  const http = BLOCK_STATUSES.has(status) ? 'blocked' : status === 404 || status === 410 ? 'gone' : status === 200 ? 'present' : 'other';
  const markers = detectBlock({ status: 0, html }); // content markers only, not the status
  const text = visibleText(html).toLowerCase();
  const needles = (identifiers ?? []).map((s) => String(s).trim().toLowerCase()).filter(Boolean);
  const present = needles.length > 0 && needles.every((n) => text.includes(n));
  const absent = needles.length > 0 && needles.every((n) => !text.includes(n));
  const content = markers.blocked ? 'blocked' : present ? 'present' : absent && GONE_TEXT.test(text) ? 'gone' : 'unknown';
  return { http, content, agreed: http === content && http !== 'other', independent: false };
}
