// MPC-11665 spike: a local stand-in for a broker, for the dry run only. Everything here is synthetic and labelled so.
// It never talks to the internet. Scenarios decide how the fake broker behaves.
import { createServer } from 'node:http';

export const SCENARIOS = ['removed', 'still-listed', 'captcha', 'login-wall'];
export const FIXTURE_NAME = 'MPT TEST Spike Person';
export const FIXTURE_CITY = 'Testville';

const profile = `<!doctype html><title>Profile</title><h1>${FIXTURE_NAME}</h1><p>Lives in ${FIXTURE_CITY}. (synthetic fixture)</p>`;
const gone = '<!doctype html><title>Gone</title><p>This profile is no longer available.</p>';
const loginWall = '<!doctype html><title>Sign in</title><p>Please sign in to continue.</p><form><input type="password" name="p"></form>';
const optOutForm = (captcha) => `<!doctype html><title>Opt out (fixture)</title>
<form method="post" action="/optout/submit">
  <input type="url" name="listing_url" placeholder="Profile URL">
  <input type="email" name="email">
  ${captcha ? '<div class="g-recaptcha" data-sitekey="fixture"></div><label>I\'m not a robot</label>' : ''}
  <button type="submit">Opt Out</button>
</form>`;
const submitted = '<!doctype html><title>Thanks</title><p>Check your email and click the link to confirm your opt out.</p>';

/** @returns {Promise<{baseUrl: string, requests: {method: string, path: string}[], close: () => Promise<void>}>} */
export async function startFixtureServer(scenario) {
  if (!SCENARIOS.includes(scenario)) throw new Error(`unknown scenario ${scenario}`);
  const requests = [];
  let optedOut = false;
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    requests.push({ method: req.method, path });
    const send = (status, body) => { res.writeHead(status, { 'content-type': 'text/html' }); res.end(body); };
    if (path === '/profile') {
      if (scenario === 'login-wall') return send(200, loginWall);
      return optedOut && scenario === 'removed' ? send(404, gone) : send(200, profile);
    }
    if (path === '/optout') return send(200, optOutForm(scenario === 'captcha'));
    if (path === '/optout/submit' && req.method === 'POST') { optedOut = true; return send(200, submitted); }
    return send(404, gone);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return { baseUrl: `http://127.0.0.1:${port}`, requests, close: () => new Promise((resolve) => server.close(resolve)) };
}
