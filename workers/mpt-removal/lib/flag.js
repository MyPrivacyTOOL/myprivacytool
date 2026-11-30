// MPC-11667c: the one switch for the removal engine. A plain Worker binding, like SCAN_ALLOWANCE_ENABLED: only the exact string "true" is on, anything else
// (unset, "false", "TRUE", "1") is off. wrangler.toml sets "false", so production is off; staging sets "true" in its own deploy config (not in this repo).
// Not a flag system: one binding, one function, checked where the run starts.
export const removalEnabled = (env) => env?.REMOVAL_ENABLED === 'true';
