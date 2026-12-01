// MPC-11541 / MPC-11569: the Live / In build / Planned badge rule. Live is the 54 checks of the web scan plus the built email checks seen returning a real result (provider, name, profile, libravatar, github-commits); nothing that does not run is ever Live.
import assert from 'node:assert/strict';
import { HEXAGON_CATALOGUE } from './catalogue.js';
import { HEXAGONS, HEXAGON_COUNT } from './registry.js';
import { EXTRA_HEXAGON_IDS } from './channels.js';
import { tileState, TILE_LABEL } from './tileState.js';
import { EMAIL_SCORED_IDS } from './scoreV2.js';
import { EMAIL_LIVE_IDS, EMAIL_BUILT_UNPROVEN_IDS } from './tileState.js';

assert.deepEqual(TILE_LABEL, { live: 'Live', in_build: 'In build', planned: 'Planned' });
const by = (s) => HEXAGON_CATALOGUE.filter((i) => tileState(i) === s);
assert.equal(HEXAGON_COUNT, 54);
assert.deepEqual(by('live').map((i) => i.id).sort(), [...HEXAGONS.map((h) => h.id), ...EMAIL_LIVE_IDS].sort(), 'Live = the 54 web scan checks + the built email checks seen returning a real result, no more, no fewer');
assert.deepEqual([...EMAIL_LIVE_IDS].sort(), ['email-github-commits', 'email-libravatar', 'email-name', 'email-profile', 'email-provider'], 'each returned a real found: provider in production, the other four in the 2026-12-01 probe (docs/probe-results/mpc-11569-email.md)');
assert.deepEqual([...EMAIL_BUILT_UNPROVEN_IDS].sort(), ['email-domain-record']);
for (const id of EMAIL_BUILT_UNPROVEN_IDS) assert.equal(tileState(HEXAGON_CATALOGUE.find((i) => i.id === id)), 'in_build', `${id} is built but not yet seen returning a real result: In build`);
assert.deepEqual([...EMAIL_SCORED_IDS].sort(), ['email-domain-record', 'email-github-commits', 'email-libravatar', 'email-name', 'email-profile', 'email-provider']);
assert.deepEqual([by('live').length, by('in_build').length, by('planned').length], [59, 132, 459]);
assert.equal(HEXAGON_CATALOGUE.length, 650, 'published count stays 650');
assert.equal(tileState(HEXAGON_CATALOGUE.find((i) => i.id === 'email-breaches')), 'in_build', 'email-breaches is not built (terms unconfirmed): In build, never Live');
assert.equal(by('live').length + by('in_build').length + by('planned').length, HEXAGON_CATALOGUE.length, 'every tile has exactly one badge');
// In build = the 90 built extras (off until their switch is on) + the 42 defined items that are not Live (email-breaches 1, the built-but-unproven email-domain-record, Telegram 30, X 10).
for (const id of EXTRA_HEXAGON_IDS) assert.equal(tileState(HEXAGON_CATALOGUE.find((i) => i.id === id)), 'in_build', `${id} is built but off`);
assert.ok(by('in_build').every((i) => i.status === 'defined' || EXTRA_HEXAGON_IDS.includes(i.id)));
// A documented-only row is never Live or In build.
assert.ok(HEXAGON_CATALOGUE.filter((i) => i.status === 'new' && !EXTRA_HEXAGON_IDS.includes(i.id)).every((i) => tileState(i) === 'planned'));
assert.ok(HEXAGON_CATALOGUE.filter((i) => i.added).every((i) => i.status === 'new' ? tileState(i) !== 'live' : true));
console.log('tileState.test.mjs ok');
