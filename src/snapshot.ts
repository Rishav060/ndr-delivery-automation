/** Writes an empty PGlite database to a file. Run at image build time; see Dockerfile. */
import { writeFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const db = await PGlite.create();
writeFileSync(process.argv[2] ?? 'pgdata.tgz', Buffer.from(await (await db.dumpDataDir('gzip')).arrayBuffer()));
await db.close();
