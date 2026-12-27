/** Creates a sandbox tenant ONCE and writes its key to .env. The key is never printed. */
import { appendFileSync, chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { config } from '../env.ts';
import { TmsClient } from '../tms/client.ts';
import { describeError, findKey, isValidKey, scrub } from '../tms/tenantKey.ts';

if (config.tmsApiKey) {
  console.log('TMS_API_KEY already set. Nothing created.');
  process.exit(0);
}
// Make sure .env is writable before creating anything.
appendFileSync('.env', '', { mode: 0o600 });

const res = await new TmsClient({ baseUrl: config.tmsBaseUrl }).post('/v1/sandbox/tenants', { name: 'ndr-probe' });
if (res.outcome !== 'confirmed') {
  console.error(`Tenant not confirmed (${res.outcome}, status ${res.status}). ${describeError(res.body)}`);
  console.error('Not retried automatically.');
  process.exit(1);
}
const key = findKey(res.body);
if (!key || !isValidKey(key)) {
  const fields = res.body && typeof res.body === 'object' ? Object.keys(res.body).map(scrub).join(', ') : 'none';
  console.error(`${key ? 'The key field has an unexpected format' : 'No recognised key field'}. Nothing saved. Response fields: ${fields}`);
  process.exit(1);
}
const current = existsSync('.env') ? readFileSync('.env', 'utf8') : '';
const kept = current.split(/\r?\n/).filter((l) => !l.startsWith('TMS_API_KEY=')).join('\n').trimEnd();
writeFileSync('.env', `${kept ? kept + '\n' : ''}TMS_API_KEY=${key}\n`);
try { chmodSync('.env', 0o600); } catch { /* not supported on Windows */ }
console.log('Tenant created. Key saved to .env (not shown).');
