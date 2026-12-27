/** One full sync from the command line. Stop the server first: the local database allows one process. */
import { openDb } from '../db.ts';
import { config, requireApiKey } from '../env.ts';
import { syncNdrs } from '../ingest.ts';
import { TmsClient } from '../tms/client.ts';

const tms = new TmsClient({ baseUrl: config.tmsBaseUrl, apiKey: requireApiKey() });
const db = await openDb(config.databaseUrl);
try {
  const result = await syncNdrs(tms, db);
  const [{ n }] = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM ndrs');
  console.log('Sync complete:', JSON.stringify(result), `| rows in database: ${n}`);
} catch (e) {
  console.error('Sync stopped:', e instanceof Error ? e.message : 'unknown error');
  console.error('Pages already saved are kept. Running again is safe.');
  process.exitCode = 1;
} finally {
  await db.close();
}
