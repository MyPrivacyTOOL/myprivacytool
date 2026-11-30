// MPC-11670: discovery sends a person's full name and city to a third party (SerpAPI). It runs ONLY for a case whose person has signed an
// authorisation that covers discovery. Rows come from public.removal_authorisations (MPC-11667): { case_id, scope, signed_at, ... }.
//   case_id null  = the authority covers every case of that person (the caller passes only that person's rows)
//   scope         = free text, up to 200 chars. Discovery needs the word `discovery` in it (split on spaces, commas, semicolons), e.g. "discovery, removal".
// No row, no `discovery` word, no signed_at, or a row for another case = no consent. Pure; the caller loads the rows.
export const DISCOVERY_SCOPE_WORD = 'discovery';

export function hasDiscoveryConsent(authorisations, caseId) {
  if (!caseId || !Array.isArray(authorisations)) return false;
  return authorisations.some((a) => {
    if (!a || typeof a.scope !== 'string' || !a.signed_at) return false;
    if (!(a.case_id === null || a.case_id === undefined || a.case_id === caseId)) return false;
    return a.scope.toLowerCase().split(/[\s,;]+/).includes(DISCOVERY_SCOPE_WORD);
  });
}
