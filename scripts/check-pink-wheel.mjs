// Run with Node 22+ in the deployment environment before starting the server.
// node --env-file=.env.pinkwheel scripts/check-pink-wheel.mjs
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

const expected = parseEnv(readFileSync(new URL('../.env.pinkwheel', import.meta.url), 'utf8'));
const env = process.env;
const backendOnly = process.argv.includes('--backend-only');
const missing = [];
for (const [name, value] of Object.entries(expected)) {
  if (env[name] !== value) missing.push(name);
}
for (const name of ['LOVABLE_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_MAPS_API_KEY', 'TWILIO_API_KEY']) {
  if (!env[name]?.trim()) missing.push(name);
}
const secret = env.SUPABASE_SERVICE_ROLE_KEY;
if (!secret?.startsWith('sb_secret_')) missing.push('SUPABASE_SERVICE_ROLE_KEY');
if (Object.keys(env).some(k => k.startsWith('VITE_') && (env[k]?.startsWith('sb_secret_') || /SERVICE_ROLE|PRIVATE_KEY/.test(k)))) missing.push('unsafe public environment');
if (missing.length) {
  console.error('Missing or inconsistent configuration', missing.join(', '));
  process.exit(1);
}
const base = 'https://vdvigmaqvjtxvtttldwf.supabase.co';
async function check(path, key) {
  const response = await fetch(base + path, {headers:{apikey:key},redirect:'error',signal:AbortSignal.timeout(10000)});
  if (!response.ok) throw Error('Supabase preflight failed at ' + path.split('?')[0] + ' HTTP ' + response.status);
  return response;
}
const settings = await (await check('/auth/v1/settings', expected.SUPABASE_PUBLISHABLE_KEY)).json();
const adminCheck = await check('/auth/v1/admin/users?page=1&per_page=1', secret);
await adminCheck.body?.cancel();
const bucket = await (await check('/storage/v1/bucket/driver-docs', secret)).json();
if (bucket.public !== false || bucket.file_size_limit !== 10485760) throw Error('Check private driver-docs settings');
const fares = await (await check('/rest/v1/fare_settings?select=vehicle',secret)).json();
if (!['car','bike','scooty'].every(kind => fares.some(row=>row.vehicle===kind))) throw Error('Missing fare settings');
for (const provider of (backendOnly ? ['email'] : ['email','google','apple'])) {
  if (!settings.external?.[provider]) throw Error('Provider not enabled: ' + provider);
}
console.log(backendOnly
  ? 'Backend checks passed. Google and Apple sign-in excluded. No release approval.'
  : 'Project, Auth providers, admin credentials, driver bucket and fares checked. Run sign-in and device tests before publishing.');
