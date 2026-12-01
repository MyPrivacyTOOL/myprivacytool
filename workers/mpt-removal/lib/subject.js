// MPC-11667h (owner choice 2026-12-01, "go with 1010"): the minimum a re-check keeps ON THE CASE once its scan has gone. City, a HASH of the email, and the listing URL
// (already a column). The person's NAME is deliberately NOT stored (this replaces the MPC-11671 design, which stored subject_name).
// Migration 20261201160000_mpc_11667h_removal_retention_reconcile.sql drops subject_name, makes the signal foreign key ON DELETE SET NULL (the case survives the purge of its scan)
// and holds a scan only before `submitted`, with a signed authorisation, for at most 30 days past its deletion time. Nothing writes these columns until the privacy owner
// agrees (MPC-11663) and the engine's submit step exists.
// Pure, apart from the hash, which uses Web Crypto (Workers and Node 20+).

export const MAX_FIELD = 200;
/** States in which a case still holds its scan (migration 20261201160000: queued ... awaiting_email). From `submitted` on, the scan is released. test/retention.test.mjs diffs this against the SQL. */
export const HOLDING_STATES = Object.freeze(['queued', 'discovering', 'found', 'submitting', 'awaiting_email']);
/** Days past the scan's own deletion time after which no case holds it any more. Diffed against the migration. */
export const HOLD_CAP_DAYS = 30;

export class SubjectError extends Error {
  constructor(code, field) {
    super(`${code}: ${field}`);
    this.name = 'SubjectError';
    this.code = code;
    this.field = field;
  }
}

const clean = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

/** Lowercase SHA-256 hex of the lower-cased, trimmed email. */
export async function hashEmail(email) {
  const e = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+$/.test(e)) throw new SubjectError('invalid_email', 'email');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(e));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * The removal_tasks patch that stores the identifiers: city and the email hash, nothing else. Any name passed in is ignored, never stored. Throws SubjectError rather than
 * store a half-filled or oversized set. The raw email is hashed here and goes no further.
 */
export async function subjectPatch({ city, email }) {
  const town = clean(city);
  if (!town) throw new SubjectError('missing', 'city');
  if (town.length > MAX_FIELD) throw new SubjectError('too_long', 'city');
  return { subject_city: town, subject_email_hash: await hashEmail(email) };
}

/**
 * The person a re-check recognises, built from the case alone (no scan). WITHOUT A NAME THIS IS ALWAYS NULL: the case holds no full_name. verify() then cannot match the person
 * on the page or in the search, so every check that needs the person comes back `unknown` and a released case can never be confirmed `removed` (test/retention.test.mjs proves it).
 * That is the safe direction, and a known gap: recognising the listing from the listing URL and city alone is a Worker change that is not made here.
 */
export function personFromCase(c) {
  const s = c?.subject;
  if (!s || !s.full_name || !s.city) return null;
  return { full_name: s.full_name, city: s.city, listing_url: c.listing_url ?? null };
}

/** True when the case holds every identifier a re-check can still use plus its listing URL: city, the email hash and the listing URL. */
export function hasIdentifiers(c) {
  const s = c?.subject;
  return Boolean(s && s.city && s.email_hash && c.listing_url);
}

/**
 * Mirror of the SQL guard mpt_scan_is_kept, for ONE removal case's contribution: does it hold its scan? Only while the case is open AND before `submitted` AND a signed
 * authorisation covers it AND the scan is at most HOLD_CAP_DAYS past its own deletion time. Closed, submitted-or-later, unauthorised or past the cap: it does not.
 * (kept_at, account_scans and accounts are separate reasons the SQL keeps, not modelled here.) test/retention.test.mjs keeps this and the migration in step.
 */
export function holdsScan(c, { open = true, authorised = false, daysPastDeletion = 0 } = {}) {
  return Boolean(open && authorised && HOLDING_STATES.includes(c?.state) && daysPastDeletion <= HOLD_CAP_DAYS);
}
