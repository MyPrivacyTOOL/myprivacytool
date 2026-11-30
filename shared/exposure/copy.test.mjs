// MPC-11569: the approved web and email wording. Checks the strings against the rules (no "clear" / "protected" / "safe" / "fixed" for a field that did not come back, no band words,
// neutral about direction) and that the display lines come from the real engine, not from typed numbers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { NOT_RETURNED_LABEL, NOT_RETURNED_COPY, WEB_METHOD_CHANGE_SENTENCE, EMAIL_METHOD_CHANGE_SENTENCE, FORBIDDEN_WORDS, headlineLine, displayLines } from './copy.js';
import { scoreWeb } from './channels/web.js';
import { scoreEmail } from './channels/email.js';
import { WEB_FIELDS, EMAIL_FIELDS } from './channels/scope.generated.js';

const noWord = (s, words) => { for (const w of words) assert.doesNotMatch(s, new RegExp(`\\b${w}\\b`, 'i'), `"${w}" in: ${s}`); };

test('the label replaces CHECKED AND CLEAR and the note is the rules page text, unchanged', () => {
  assert.equal(NOT_RETURNED_LABEL, 'DID NOT COME BACK');
  noWord(NOT_RETURNED_LABEL, FORBIDDEN_WORDS);
  assert.equal(NOT_RETURNED_COPY, 'This field did not come back in this scan. That can mean your settings hid it, or that you never filled it in - a single scan cannot tell the difference.');
});

test('the method-change sentences are neutral about direction and use none of the forbidden words', () => {
  for (const s of [WEB_METHOD_CHANGE_SENTENCE, EMAIL_METHOD_CHANGE_SENTENCE]) {
    noWord(s, FORBIDDEN_WORDS);
    assert.doesNotMatch(s, /more exposed|less exposed|higher|lower|better|worse|improv|risk(ier)? than before/i, s);
    assert.doesNotMatch(s, /\b(low|medium|high)\b exposure/i, 'no band words');
  }
  assert.match(WEB_METHOD_CHANGE_SENTENCE, /can read differently from before/);
  assert.match(WEB_METHOD_CHANGE_SENTENCE, /Nothing about your device or your settings changed\./);
  assert.match(EMAIL_METHOD_CHANGE_SENTENCE, /separate number/);
  assert.match(EMAIL_METHOD_CHANGE_SENTENCE, /cannot be compared/);
});

test('web: the display lines come from the engine: score and the unweighted count side by side, position in the range, no band', () => {
  const all = WEB_FIELDS.map((f) => ({ id: f.id, status: 'found' }));
  const full = displayLines(scoreWeb(all));
  assert.equal(full.headline, 'Exposure 100 · 47 of 47 fields returned');
  assert.match(full.position, /^100% of the range you can change \(0% = nothing changeable is exposed, 100% = all of it is; the lowest possible score is 76\)$/);
  assert.ok(full.recoverable === null || /points? from \d+ settings? you can change/.test(full.recoverable));
  const settingsIds = new Set(WEB_FIELDS.filter((f) => f.group === 'settings').map((f) => f.id));
  const hardened = displayLines(scoreWeb(WEB_FIELDS.map((f) => ({ id: f.id, status: settingsIds.has(f.id) ? 'clear' : 'found' }))));
  assert.equal(hardened.headline, 'Exposure 76 · 38 of 47 fields returned');
  assert.match(hardened.position, /^0% of the range you can change/);
  for (const v of [full, hardened]) { noWord(Object.values(v).filter(Boolean).join(' '), ['protected', 'safe', 'fixed']); assert.doesNotMatch(Object.values(v).join(' '), /\b(low|medium|high) exposure\b/i); }
});

test('email: same shape, its own floor', () => {
  const found = EMAIL_FIELDS.map((f) => ({ id: f.id, status: 'found' }));
  const r = displayLines(scoreEmail(found));
  assert.equal(r.headline, `Exposure 100 · ${EMAIL_FIELDS.length} of ${EMAIL_FIELDS.length} fields returned`);
  assert.match(r.position, /the lowest possible score is 40\)$/);
});

test('an incomplete or missing scan has no display lines: nothing is invented', () => {
  assert.equal(headlineLine(null), null);
  assert.equal(displayLines(undefined), null);
  assert.equal(displayLines(scoreWeb([])), null);
  assert.equal(headlineLine(scoreEmail([{ id: EMAIL_FIELDS[0].id, status: 'not_checked' }])), null);
});
