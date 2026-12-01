// MPC-11671, decision 7 section 2.4: the minimum a re-check needs to recognise the person, kept ON THE CASE so the scan can purge once the case has been submitted (the database detaches the case from the scan at that point).
// Name, city, listing URL (already a column) and a HASH of the email. Never the email, never a phone, address or scan data.
// Migration 20261201100000_mpc_11671_case_identifiers_retention.sql adds the columns and a trigger that detaches a submitted case holding all of them.
// Pure, apart from the hash, which uses Web Crypto (Workers and Node 20+).

export const MAX_FIELD = 200;
/** States from which a case has reached `submitted`. A re-filing sends the state back to submitting; the SQL guard also reads the event log for that. */
export const SUBMITTED_OR_LATER = Object.freeze(['submitted', 'recheck_due', 'removed', 'still_listed']);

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
 * The removal_tasks patch that stores the identifiers. Throws SubjectError rather than store a half-filled or oversized set: the purge guard treats a case with
 * any of the three missing as one that cannot stand alone, so a partial write would only hold the scan longer, but an over-long value would fail the CHECK.
 * The raw email is hashed here and goes no further.
 */
export async function subjectPatch({ full_name, city, email }) {
  const name = clean(full_name);
  const town = clean(city);
  if (!name) throw new SubjectError('missing', 'full_name');
  if (!town) throw new SubjectError('missing', 'city');
  if (name.length > MAX_FIELD) throw new SubjectError('too_long', 'full_name');
  if (town.length > MAX_FIELD) throw new SubjectError('too_long', 'city');
  return { subject_name: name, subject_city: town, subject_email_hash: await hashEmail(email) };
}

/** The person a re-check recognises, built from the case alone (no scan). Null if the case does not hold the identifiers yet. */
export function personFromCase(c) {
  const s = c?.subject;
  if (!s || !s.full_name || !s.city) return null;
  return { full_name: s.full_name, city: s.city, listing_url: c.listing_url ?? null };
}

/** True when the case holds every identifier the re-check needs plus its listing URL. Mirror of the identifier test in the trigger. */
export function hasIdentifiers(c) {
  const s = c?.subject;
  return Boolean(s && s.full_name && s.city && s.email_hash && c.listing_url);
}

/**
 * Mirror of the SQL trigger removal_tasks_standalone for ONE case: will the database detach it from its scan (signal_id -> null)? Only an open case that has reached
 * submitted (by state, or because the event log holds a move to submitted: pass `hasSubmittedEvent`) AND holds its identifiers. A detached case no longer holds its scan,
 * so the scan can purge; every other open case stays linked and keeps holding it. `open: false` never detaches (closing clears the identifiers instead).
 * test/retention.test.mjs keeps this and the migration in step.
 */
export function detachesFromScan(c, { open = true, hasSubmittedEvent = false } = {}) {
  if (!open) return false;
  return hasIdentifiers(c) && (SUBMITTED_OR_LATER.includes(c.state) || hasSubmittedEvent);
}
