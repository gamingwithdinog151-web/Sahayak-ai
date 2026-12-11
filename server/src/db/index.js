import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let impl = null;

function resolvePgSsl(url) {
  if (process.env.PGSSL === 'false') return false;
  if (
    process.env.PGSSL === 'true' ||
    /sslmode=(require|verify-full|verify-ca)/i.test(url) ||
    /\.render\.com/i.test(url)
  ) {
    return { rejectUnauthorized: false };
  }
  return undefined;
}

/**
 * Database adapter.
 * - DATABASE_URL set  -> real PostgreSQL server via `pg` (production / Render Postgres).
 * - otherwise         -> PGlite (embedded PostgreSQL) for zero-setup local dev & tests only.
 * Both expose: query(text, params), exec(sql), tx(fn), close().
 */
export async function initDb(opts = {}) {
  if (impl) return impl;
  const url = (opts.databaseUrl ?? config.databaseUrl ?? '').trim();
  const pgliteDir = opts.pgliteDir ?? config.pgliteDir;

  if (!url && config.isProd && !config.allowPgliteInProd && pgliteDir !== 'memory://') {
    throw new Error(
      'DATABASE_URL is required in production. Connect a Render PostgreSQL database so store data is never stored on ephemeral local storage.'
    );
  }

  if (url) {
    const pg = (await import('pg')).default;
    pg.types.setTypeParser(1700, (v) => parseFloat(v));
    pg.types.setTypeParser(20, (v) => parseInt(v, 10));
    const pool = new pg.Pool({
      connectionString: url,
      ssl: resolvePgSsl(url),
      max: Number(process.env.PG_POOL_MAX || 10),
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    });
    pool.on('error', (err) => {
      console.error('[db] Unexpected idle PostgreSQL client error:', err.message);
    });
    impl = {
      kind: 'postgres',
      query: (text, params) => pool.query(text, params),
      exec: (sql) => pool.query(sql),
      async tx(fn) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const result = await fn({ query: (t, p) => client.query(t, p) });
          await client.query('COMMIT');
          return result;
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release();
        }
      },
      close: () => pool.end(),
    };
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    const parsers = { 1700: (v) => parseFloat(v), 20: (v) => parseInt(v, 10) };
    let pglite;
    if (pgliteDir === 'memory://') {
      pglite = new PGlite({ parsers });
    } else {
      const abs = path.resolve(pgliteDir);
      fs.mkdirSync(abs, { recursive: true });
      pglite = new PGlite(abs, { parsers });
    }
    await pglite.waitReady;
    impl = {
      kind: 'pglite',
      query: (text, params) => pglite.query(text, params),
      exec: (sql) => pglite.exec(sql),
      tx: (fn) => pglite.transaction((tx) => fn({ query: (t, p) => tx.query(t, p) })),
      close: () => pglite.close(),
    };
  }

  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await impl.exec(schema);
  return impl;
}

export function db() {
  if (!impl) throw new Error('Database not initialised');
  return impl;
}

export async function closeDb() {
  if (impl) {
    await impl.close();
    impl = null;
  }
}
