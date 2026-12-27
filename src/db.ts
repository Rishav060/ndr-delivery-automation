/** Postgres everywhere: PGlite (embedded, no install) locally, a Postgres server via DATABASE_URL when deployed. */
import { mkdirSync, readFileSync } from 'node:fs';
import pg from 'pg';
import { PGlite } from '@electric-sql/pglite';

export type Query = <T = Record<string, any>>(sql: string, params?: unknown[]) => Promise<T[]>;
export interface Db { query: Query; tx<T>(fn: (q: Query) => Promise<T>): Promise<T>; close(): Promise<void>; }

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS ndrs (
     ndr_id text PRIMARY KEY,           -- duplicate protection
     awb text NOT NULL, brand text, reason_code text, courier_remark text, attempt_no int,
     attempted_at text, payment_mode text, cod_amount int, preferred_language text,
     customer_name text, phone text, city text, pincode text, line1 text,
     tms_status text NOT NULL,
     first_seen_at timestamptz NOT NULL DEFAULT now(), last_seen_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS ndrs_awb ON ndrs (awb)`,
  `CREATE TABLE IF NOT EXISTS timeline_events (
     id serial PRIMARY KEY, ndr_id text NOT NULL REFERENCES ndrs(ndr_id),
     kind text NOT NULL, detail text NOT NULL, at timestamptz NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS events_ndr ON timeline_events (ndr_id)`,
  `CREATE TABLE IF NOT EXISTS conversations (
     ndr_id text PRIMARY KEY REFERENCES ndrs(ndr_id), state jsonb NOT NULL, status text NOT NULL, lang text NOT NULL,
     engaged boolean NOT NULL DEFAULT false, confirmed boolean NOT NULL DEFAULT false,
     started_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS messages (
     id serial PRIMARY KEY, ndr_id text NOT NULL REFERENCES conversations(ndr_id), sender text NOT NULL,
     body text NOT NULL, sensitive boolean NOT NULL DEFAULT false, at timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS actions (
     id serial PRIMARY KEY, ndr_id text NOT NULL REFERENCES ndrs(ndr_id), awb text NOT NULL, attempt_no int NOT NULL,
     type text NOT NULL, payload jsonb NOT NULL, idem_key text NOT NULL, status text NOT NULL, http_status int,
     created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`,
  // The double-booking guard: one live resolution per delivery attempt, one opt-out per shipment.
  `CREATE UNIQUE INDEX IF NOT EXISTS one_resolution ON actions (awb, attempt_no) WHERE status <> 'rejected' AND type <> 'opt_out'`,
  `CREATE UNIQUE INDEX IF NOT EXISTS one_opt_out ON actions (awb) WHERE type = 'opt_out'`,
  `CREATE TABLE IF NOT EXISTS optouts (phone_hash text PRIMARY KEY, at timestamptz NOT NULL DEFAULT now())`,
];

/** dataDir "memory://" gives a throwaway database for tests. */
export async function openDb(databaseUrl = '', dataDir = '.pgdata'): Promise<Db> {
  let db: Db;
  if (databaseUrl) {
    const pool = new pg.Pool({ connectionString: databaseUrl, max: 5 });
    db = {
      query: async (sql, params) => (await pool.query(sql, params as any[])).rows,
      async tx(fn) {
        const c = await pool.connect();
        try {
          await c.query('BEGIN');
          const out = await fn(async (sql, params) => (await c.query(sql, params as any[])).rows as any[]);
          await c.query('COMMIT');
          return out;
        } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
      },
      close: () => pool.end(),
    };
  } else {
    // PGlite creates only the last folder, and data/ is not in git, so a fresh clone lacks the parent.
    if (!dataDir.includes('://')) mkdirSync(dataDir, { recursive: true });
    // Creating a database from scratch needs more memory than a 512 MB host has; loading a snapshot does not.
    const snapshot = dataDir === 'memory://' ? process.env.PGLITE_SNAPSHOT : undefined;
    const lite = await PGlite.create(dataDir, snapshot ? { loadDataDir: new Blob([readFileSync(snapshot)]) } : {});
    db = {
      query: async (sql, params) => (await lite.query(sql, params as any[])).rows as any[],
      tx: (fn) => lite.transaction((t) => fn(async (sql, params) => (await t.query(sql, params as any[])).rows as any[])) as any,
      close: () => lite.close(),
    };
  }
  for (const statement of SCHEMA) await db.query(statement);
  return db;
}
