// MPC-11569: the owner-approved wording for the web and email exposure numbers (approved 2026-11-29, "Y"; source: docs/exposure-tier-1-copy-draft.md, rules page sections 1, 4, 11).
// NOTHING calls this yet: no page, report, email or baseline uses it, and the web headline is still exposure-v1. It is here so the wording is one tested place, ready for the
// headline switch (a separate decision). Telegram keeps using methodChangeSentence() in exposure.js, unchanged.
import { NOT_RETURNED_COPY, FORBIDDEN_FOR_NOT_RETURNED, positionText } from './exposure.js';

/** Replaces "CHECKED AND CLEAR" for a field that did not come back (rule 4). The explanation under it is NOT_RETURNED_COPY, unchanged. */
export const NOT_RETURNED_LABEL = 'DID NOT COME BACK';
export { NOT_RETURNED_COPY };

/** Rule 11: one sentence with a method change. Neutral about direction on purpose: shadow data showed the new method reading LOWER than v1, so a sentence about being more exposed would be false. */
export const WEB_METHOD_CHANGE_SENTENCE = 'Your web exposure number is now worked out a new way, so it can read differently from before. Each field now counts by how risky it is, and a field that did not come back stays in the total. Nothing about your device or your settings changed.';
export const EMAIL_METHOD_CHANGE_SENTENCE = 'This is a new, separate number for your email address. It is not added to your web number and cannot be compared with it.';

/** `Exposure 91 · 44 of 47 fields returned` (rule 1: the score and the unweighted count, always side by side). null when the scan is incomplete: nothing is invented. */
export function headlineLine(result) {
  if (!result || result.status !== 'scored') return null;
  return `Exposure ${result.score} · ${result.countText}`;
}

/** Everything a page or report shows for one channel, in the approved order. Bands are deliberately absent: the position in the range you can change is shown instead (owner decision 2026-11-29). */
export function displayLines(result) {
  if (!result || result.status !== 'scored') return null;
  return {
    headline: headlineLine(result),
    position: positionText(result),
    recoverable: result.recoverable ? result.recoverable.text : null,
    notReturnedLabel: NOT_RETURNED_LABEL,
    notReturnedNote: NOT_RETURNED_COPY,
  };
}

/** Words the rules forbid for a field that did not come back (rule 4), exported so a caller can run the same check on its own strings. */
export const FORBIDDEN_WORDS = FORBIDDEN_FOR_NOT_RETURNED;
