/** `npm run demo`: the whole product against the mock TMS. Uses its own database and never touches .env keys. */
import { startServer } from '../server.ts';
import { startMockTms } from './tms.ts';

const mock = await startMockTms({ count: 60 });
await startServer({ baseUrl: mock.url, apiKey: 'mock-key', dataDir: 'data/demo-db', databaseUrl: '', mock: true });
