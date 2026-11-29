export type TileState = 'live' | 'in_build' | 'planned';
export const TILE_LABEL: Record<TileState, string>;
export function tileState(item: { id: string; status?: string }): TileState;
/** Built email checks that have been seen returning a real result (MPC-11569). */
export const EMAIL_LIVE_IDS: readonly string[];
/** Built email checks that are not Live yet: they have only ever returned clear. */
export const EMAIL_BUILT_UNPROVEN_IDS: readonly string[];
