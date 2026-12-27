/** `npm run demo`: the whole product against the mock TMS. Uses its own database and never touches .env keys. */
import { startServer } from '../server.ts';
import { startMockTms } from './tms.ts';

const mock = await startMockTms({ count: 60 });
// The Docker image ships a ready-made empty database. Small hosts wipe their disk on restart, so keep it in memory there.
const dataDir = process.env.PGLITE_SNAPSHOT ? 'memory://' : 'data/demo-db';
await startServer({ baseUrl: mock.url, apiKey: 'mock-key', dataDir, databaseUrl: '', mock: true });
