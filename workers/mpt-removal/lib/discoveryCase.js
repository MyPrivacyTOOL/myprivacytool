// MPC-11670: discovery for ONE case, from the case's own identifiers. INERT: nothing calls this (no route, no cron, no queue handler), it only decides and returns.
// Where the person comes from: the case itself (removal_tasks.subject_name and subject_city, MPC-11671 decision 7 section 2.4), never the scan.
// Who may be searched: only a case whose person has a signed removal_authorisations row that names `discovery` (lib/consent.js). That row is created by the authorised-agent
// flow (MPC-11663), which does not exist yet, so today no case can pass this guard. The guard is the point: no row, no search, nothing sent.
// It does NOT change state or write events. It returns the removal_tasks patch for the owner of the state machine (lib/run.js) to apply through assertTransition
// (discovering -> found). A case that is not in `discovering` is refused.
import { removalDb } from './db.js';
import { RECIPES } from '../recipes/index.js';
import { personFromCase } from './subject.js';
import { runDiscovery } from './discoveryRun.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const enc = encodeURIComponent;

/** Read the case and the person's authorisations for it. Null when the case id is malformed or no such case. Never returns the email hash. */
export async function loadDiscoveryInput(env, caseId, fetchImpl = undefined) {
  if (typeof caseId !== 'string' || !UUID.test(caseId)) return null; // the id goes into a PostgREST filter: only a UUID is allowed through
  const { call } = removalDb(env, fetchImpl);
  const tasks = await call('removal_tasks', 'GET', `select=case_id,user_id,state,recipe_id,listing_url,subject_name,subject_city&case_id=eq.${enc(caseId)}&limit=1`);
  const task = Array.isArray(tasks) && tasks.length ? tasks[0] : null;
  if (!task || typeof task.user_id !== 'string' || !UUID.test(task.user_id)) return null;
  // This person's authorisations for this case, or for every case of theirs (case_id null): the same rule mpt_scan_is_kept uses.
  const auths = await call('removal_authorisations', 'GET', `select=case_id,scope,signed_at&user_id=eq.${enc(task.user_id)}&or=(case_id.eq.${enc(caseId)},case_id.is.null)`);
  return { task, authorisations: Array.isArray(auths) ? auths : [] };
}

/**
 * @param task            a removal_tasks row from loadDiscoveryInput
 * @param authorisations  that person's rows
 * @returns { ok:false, refused } | { ok:true, result, patch }   patch is null unless a listing verified; the first verified listing wins
 */
export async function runDiscoveryForCase({ task, authorisations, search, fetchPage, budget, recipes = RECIPES }) {
  if (!task || task.state !== 'discovering') return { ok: false, refused: 'case_not_discovering' };
  const blank = (v) => typeof v !== 'string' || v.trim() === '';
  if (blank(task.subject_name) || blank(task.subject_city)) return { ok: false, refused: 'subject_missing' }; // personFromCase would accept spaces
  const person = personFromCase({ subject: { full_name: task.subject_name, city: task.subject_city }, listing_url: task.listing_url });
  if (!person) return { ok: false, refused: 'subject_missing' };
  const recipe = recipes[task.recipe_id];
  if (!recipe) return { ok: false, refused: 'unknown_recipe' };
  const r = await runDiscovery({ caseId: task.case_id, person, authorisations, brokers: [recipe], search, fetchPage, budget });
  if (!r.ok) return r; // { ok:false, refused:'consent_missing' }
  return { ok: true, result: r.results[0], patch: r.patches[0] ?? null };
}
