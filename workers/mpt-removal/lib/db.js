// MPC-11671: the database ports for the re-check run, over PostgREST (the same service_role pattern as workers/scan-report/lib/supabase.js). Every request goes through the
// recipient wrapper (registry key "supabase") with the data items it carries declared. The tables are removal_tasks, removal_events and removal_evidence
// (MPC-11667 + migrations 20261129090000 and 20261129100000). lib/rows.js does the column mapping; this file only moves rows.
//
// Idempotency lives in the tables, not here: removal_events is unique on (case_id, check_index) and removal_evidence on (case_id, check_index, phase, kind) (partial
// unique indexes), so both inserts are `Prefer: resolution=ignore-duplicates` with NO on_conflict column list. PostgREST then sends a bare `ON CONFLICT DO NOTHING`,
// which works with a partial index; a column list would not (Postgres cannot infer a partial index from one).
//
// Errors carry a code only (supabase_http_<status>), never the response body: PostgREST can echo a value that violated a constraint.

import { callRecipient } from '../../../shared/recipients/outbound.ts';
import { workerRecipientContext } from '../../../shared/recipients/worker-ctx.ts';
import { eventToRow, rowToEvent, evidenceToRow, rowToCase, casePatchToRow } from './rows.js';
import { RECHECKABLE_STATES } from './recheck.js';
import { recordOutcome } from './autoDisable.js';

// What a request to each table can carry. removal_tasks and removal_evidence hold the listing URL, which usually contains the person's name (and sometimes a city).
// removal_events is the anonymous log: codes, states and ids only. Declared in full, never trimmed to get a call through.
const ITEMS = { removal_tasks: ['name', 'city'], removal_evidence: ['name', 'city'], removal_events: [] };

const enc = encodeURIComponent;
const HEALTH_WINDOW = 300;

export function removalDb(env, fetchImpl = undefined) {
  const ctx = workerRecipientContext(env, { fetchImpl });
  const base = `${String(env.SUPABASE_URL).replace(/\/+$/, '')}/rest/v1`;
  async function call(table, method, query, body, prefer) {
    const res = await callRecipient('supabase', {
      url: `${base}/${table}${query ? `?${query}` : ''}`,
      sent: ITEMS[table],
      init: {
        method,
        headers: {
          apikey: env.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
          'Content-Type': 'application/json',
          ...(prefer ? { Prefer: prefer } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
    }, ctx);
    if (!res.ok) throw Object.assign(new Error(`supabase_http_${res.status}`), { name: 'SupabaseError', code: `supabase_http_${res.status}`, status: res.status });
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }
  return { call };
}

/**
 * The ports runDueRechecks() takes, over the real tables.
 * @param env           { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, EVIDENCE? }
 * @param opts.fetchPage the browser layer: (case) -> { page, person, artifacts }. Not built yet (MPC-11665/11666); the caller must pass it.
 * @param opts.fetchImpl test seam
 */
export function makePorts(env, { fetchPage, fetchImpl } = {}) {
  const { call } = removalDb(env, fetchImpl);

  const eventRow = async (caseId, checkIndex) => {
    const rows = await call('removal_events', 'GET', `case_id=eq.${enc(caseId)}&check_index=eq.${Number(checkIndex)}&select=*&limit=1`);
    return Array.isArray(rows) && rows.length ? rowToEvent(rows[0]) : null;
  };

  return {
    fetchPage,
    evidenceBucket: env.EVIDENCE ?? null, // the R2 binding once MPC-11666 provisions it; null until then (rows then carry r2_not_provisioned)

    // Open cases only (decision 7: a closed case is not checked), in a checkable state, whose time has come. A removed case is re-checked too.
    async listDue(nowIso, limit) {
      const states = RECHECKABLE_STATES.join(',');
      const tasks = await call('removal_tasks', 'GET',
        `select=case_id,state,recipe_id,recipe_version,listing_url,broker_name,next_check_at,attempts&is_open=eq.true&state=in.(${states})&next_check_at=lte.${enc(nowIso)}&order=next_check_at.asc&limit=${Number(limit)}`);
      if (!Array.isArray(tasks) || tasks.length === 0) return [];
      const ids = tasks.map((t) => t.case_id).join(',');
      const events = await call('removal_events', 'GET', `select=case_id,check_index,to_state,outcome,created_at&case_id=in.(${ids})&order=created_at.asc`);
      const byCase = new Map();
      for (const e of Array.isArray(events) ? events : []) byCase.set(e.case_id, [...(byCase.get(e.case_id) ?? []), e]);
      return tasks.map((t) => rowToCase(t, byCase.get(t.case_id) ?? []));
    },

    // The run's key is `${case_id}:check:${n}`; the table's key is (case_id, check_index).
    async findEvent(eventKey) {
      const [caseId, , n] = String(eventKey).split(':');
      return eventRow(caseId, n);
    },

    async storeEvidence(row) {
      await call('removal_evidence', 'POST', '', evidenceToRow(row), 'resolution=ignore-duplicates,return=minimal');
    },

    // Insert-or-ignore. On a conflict nothing comes back, so the stored row is read and returned with inserted:false.
    async recordEvent(event) {
      const rows = await call('removal_events', 'POST', '', eventToRow(event), 'resolution=ignore-duplicates,return=representation');
      if (Array.isArray(rows) && rows.length) return { inserted: true, event: rowToEvent(rows[0]) };
      const existing = await eventRow(event.case_id, event.check_index);
      if (!existing) throw Object.assign(new Error('event_not_stored'), { name: 'EventNotStored', code: 'event_not_stored' });
      return { inserted: false, event: existing };
    },

    async updateCase(caseId, patch) {
      const body = casePatchToRow(patch);
      if (Object.keys(body).length === 0) return;
      await call('removal_tasks', 'PATCH', `case_id=eq.${enc(caseId)}`, body, 'return=minimal');
    },

    // Recipe health is DERIVED from the event log, so it needs no table of its own: replay the recent check outcomes, oldest first, through autoDisable.
    // A version with three failures in a row is disabled and stays so (autoDisable keeps it disabled), because it gets no new events while it is skipped.
    health: {
      async load() {
        const rows = await call('removal_events', 'GET',
          `select=recipe_id,recipe_version,outcome,created_at&check_index=not.is.null&recipe_id=not.is.null&order=created_at.desc&limit=${HEALTH_WINDOW}`);
        let state = {};
        for (const r of [...(Array.isArray(rows) ? rows : [])].reverse()) {
          if (!r.recipe_id || !Number.isInteger(r.recipe_version)) continue;
          state = recordOutcome(state, { recipeId: r.recipe_id, version: r.recipe_version, outcome: r.outcome === 'unknown' ? 'unknown' : 'ok' }).state;
        }
        return state;
      },
      async save() { /* derived from removal_events on the next load; nothing to store */ },
    },
  };
}
