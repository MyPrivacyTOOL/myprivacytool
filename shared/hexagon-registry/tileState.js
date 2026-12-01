// MPC-11541: the one rule for the Live / In build / Planned badge on every /footprint/ tile. Same three words and meanings as the feature-state config
// (src/config/featureStatus.ts, MPC-9836) and the Footprint Path tiles (src/config/footprintPathTiles.ts): Live = running today; In build = built but off; Planned = documented only.
//   live      a check that runs today: one of the 54 checks of the web scan (registry.js HEXAGONS), or a built email check that has been SEEN returning a real
//             result (EMAIL_LIVE_IDS below). Nothing else is ever Live: a check that does not run, or has never been seen returning anything but "clear", is not marked
//             Live. An email hexagon that is not built (email-breaches: "not built: terms unconfirmed") stays In build.
//   in_build  built in the code but not a running check: the built extras (EXTRA_HEXAGON_IDS in channels.js, off until their switch is on) and the catalogue items already
//             defined in the code that are not Live (the unbuilt email check, Telegram 30, X candidates).
//   planned   everything else: found in the platform documentation, not built, not checked.
// Changing a state means changing the code (the 54, the email build_status, EXTRA_HEXAGON_IDS) or the catalogue `status`; this file has no list of its own.
import { HEXAGONS } from './registry.js';
import { EXTRA_HEXAGON_IDS } from './channels.js';
import { EMAIL_SCORED_IDS } from './scoreV2.js';

export const TILE_LABEL = { live: 'Live', in_build: 'In build', planned: 'Planned' };

/**
 * MPC-11569: the built email checks that count as Live. Rule from the task: no check goes Live unless it was observed returning real data at least once.
 * Production (2026-11-07 to 2026-11-27) showed only email-provider had ever returned `found`. On 2026-12-01 a probe of the real check functions (scripts/probe-email-checks.mjs, record: docs/probe-results/mpc-11569-email.md) observed `found` for email-name, email-profile, email-libravatar and email-github-commits, each with a `clear` control.
 * email-domain-record has not returned `found` anywhere (see the record), so it stays In build until one is recorded; then add the id here (and to EMAIL_LIVE_IDS in public/footprint/index.html).
 */
export const EMAIL_LIVE_IDS = Object.freeze(['email-name', 'email-provider', 'email-profile', 'email-libravatar', 'email-github-commits']);
/** Built email checks that are not Live yet (waiting for a `found` to be observed). */
export const EMAIL_BUILT_UNPROVEN_IDS = Object.freeze(EMAIL_SCORED_IDS.filter((id) => !EMAIL_LIVE_IDS.includes(id)));

const LIVE = new Set([...HEXAGONS.map((h) => h.id), ...EMAIL_LIVE_IDS]);
const EXTRA = new Set(EXTRA_HEXAGON_IDS);

/** @param {{ id: string, status?: string }} item a catalogue item */
export function tileState(item) {
  if (LIVE.has(item.id)) return 'live';
  if (EXTRA.has(item.id) || item.status === 'defined') return 'in_build';
  return 'planned';
}
