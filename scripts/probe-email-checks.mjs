// MPC-11569: probe the built email checks against a real address and print ONLY the status (found / clear / not_checked) and the reason on a failure.
// It runs the REAL check functions from workers/scan-report/lib/emailHexagons.js with real network calls, so a `found` here is a real observation of that check.
// It never prints the value text (that can contain personal detail) and never prints the address unless you pass --show-address.
// Usage: node scripts/probe-email-checks.mjs --check email-github-commits --address noreply@anthropic.com --label bot-address [--show-address]
//   --check  one of: email-name email-profile email-libravatar email-domain-record email-github-commits
import { checkNameInAddress, checkPublicProfile, checkLibravatar, checkDomainRecord, checkGithubCommits } from '../workers/scan-report/lib/emailHexagons.js';

const RUN = {
  'email-name': (a) => checkNameInAddress(a),
  'email-profile': (a) => checkPublicProfile(a, undefined, { timeoutMs: 10000 }),
  'email-libravatar': (a) => checkLibravatar(a, undefined, { timeoutMs: 10000 }),
  'email-domain-record': (a) => checkDomainRecord(a, undefined, { timeoutMs: 10000 }),
  'email-github-commits': (a) => checkGithubCommits(a, undefined, { timeoutMs: 10000 }),
};
const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const check = arg('check'); const address = arg('address'); const label = arg('label') || 'unlabelled';
if (!RUN[check] || !address) { console.error('usage: --check <id> --address <email> --label <name> [--show-address]'); process.exit(2); }
const r = await RUN[check](address);
const shown = process.argv.includes('--show-address') ? address : '(address not printed)';
console.log(JSON.stringify({ check, label, address: shown, status: r.status, reason: r.reason ?? null, at: new Date().toISOString() }));
