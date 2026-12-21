// Upload a zip to the Chrome Web Store (API v2) and submit it for review, using a service-account JSON key.
//   node scripts/cws-publish.mjs dist/soopcap-x.y.z.zip   upload + submit
//   node scripts/cws-publish.mjs --check                   only verify credentials (fetchStatus)
// env: CWS_SA_KEY (service-account JSON), CWS_PUBLISHER_ID, CWS_EXTENSION_ID
import { readFileSync } from 'node:fs';
import { createSign } from 'node:crypto';

const { CWS_SA_KEY, CWS_PUBLISHER_ID, CWS_EXTENSION_ID } = process.env;
const fail = (msg) => { console.error(`::error::${msg}`); process.exit(1); };
if (!CWS_SA_KEY) fail('CWS_SA_KEY secret is missing (service-account JSON key). See DISTRIBUTION.md');
if (!CWS_PUBLISHER_ID || !CWS_EXTENSION_ID) fail('CWS_PUBLISHER_ID / CWS_EXTENSION_ID not set');

const API = 'https://chromewebstore.googleapis.com';
const ITEM = `publishers/${CWS_PUBLISHER_ID}/items/${CWS_EXTENSION_ID}`;
const SCOPE = 'https://www.googleapis.com/auth/chromewebstore';
const b64url = (b) => Buffer.from(b).toString('base64url');

async function accessToken() {
  let key;
  try { key = JSON.parse(CWS_SA_KEY); } catch { fail('CWS_SA_KEY is not valid JSON'); }
  const tokenUri = key.token_uri || 'https://oauth2.googleapis.com/token';
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: key.private_key_id }))}.${b64url(JSON.stringify({
    iss: key.client_email, scope: SCOPE, aud: tokenUri, iat: now, exp: now + 3600,
  }))}`;
  const sig = createSign('RSA-SHA256').update(unsigned).sign(key.private_key);
  const res = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${b64url(sig)}` }),
  });
  const j = await res.json();
  if (!res.ok || !j.access_token) fail(`token request failed: ${res.status} ${JSON.stringify(j)}`);
  return j.access_token;
}

async function call(token, method, url, body, headers = {}) {
  const res = await fetch(url, { method, headers: { Authorization: `Bearer ${token}`, ...headers }, body });
  const text = await res.text();
  let j; try { j = JSON.parse(text); } catch { j = { raw: text }; }
  if (!res.ok) fail(`${method} ${url} -> ${res.status} ${text}`);
  return j;
}
const status = (t) => call(t, 'GET', `${API}/v2/${ITEM}:fetchStatus`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const token = await accessToken();

if (process.argv[2] === '--check') {
  const s = await status(token);
  console.log('Credentials OK. Store status:', JSON.stringify({
    published: s.publishedItemRevisionStatus, submitted: s.submittedItemRevisionStatus, takenDown: s.takenDown, warned: s.warned,
  }, null, 2));
  process.exit(0);
}

const zip = process.argv[2];
if (!zip) fail('usage: cws-publish.mjs <zip> | --check');

console.log(`Uploading ${zip} ...`);
let up = await call(token, 'POST', `${API}/upload/v2/${ITEM}:upload`, readFileSync(zip));
let state = up.uploadState;
for (let i = 0; state === 'IN_PROGRESS' && i < 60; i++) {
  await sleep(5000);
  state = (await status(token)).lastAsyncUploadState;
  console.log('  upload state:', state);
}
if (state !== 'SUCCEEDED') fail(`upload did not succeed: ${state} ${JSON.stringify(up)}`);
console.log(`Uploaded version ${up.crxVersion || '(processed)'}.`);

const pub = await call(token, 'POST', `${API}/v2/${ITEM}:publish`, JSON.stringify({ publishType: 'DEFAULT_PUBLISH' }), { 'Content-Type': 'application/json' });
console.log(`Submitted: state=${pub.state}`);
for (const w of (pub.warningInfo && pub.warningInfo.warnings) || []) console.log(`::warning::${w.reason}: ${w.description}`);
if (pub.state === 'REJECTED' || pub.state === 'CANCELLED') fail(`publish state ${pub.state}`);
