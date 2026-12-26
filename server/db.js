import pg from 'pg';
import { readFile, readdir } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { log } from './log.js';

const MIGRATIONS = new URL('./migrations/', import.meta.url);

export async function openDB(url = process.env.DATABASE_URL, { waitMs = 30000 } = {}) {
  if (!url)
    throw new Error(
      'DATABASE_URL is required. Start PostgreSQL with docker compose up -d postgres redis.',
    );
  await runMigrations(url, waitMs);
  const pool = new pg.Pool({
    connectionString: url,
    max: Number(process.env.DB_POOL_MAX || 12),
    connectionTimeoutMillis: 3000,
    statement_timeout: 3000,
    query_timeout: 4000,
    idleTimeoutMillis: 30000,
    keepAlive: true,
  });
  // PostgreSQL restarting closes idle connections. Without this listener that is an unhandled
  // 'error' event, which would take the whole process down with it.
  pool.on('error', (error) =>
    log.warn('Idle PostgreSQL connection lost', { error: error.message }),
  );
  return {
    query: (sql, args = []) => pool.query(sql, args),
    async transaction(fn) {
      const client = await pool.connect();
      let broken;
      // The pool only listens on idle connections. One that dies mid-transaction must not
      // surface as an unhandled 'error' event either, and must never go back into the pool.
      const lost = (error) => (broken = error);
      client.on('error', lost);
      try {
        await client.query('BEGIN');
        const result = await fn(client);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        // If ROLLBACK fails the connection is unusable: drop it, and report the first error.
        await client.query('ROLLBACK').catch((rollbackError) => (broken ||= rollbackError));
        throw error;
      } finally {
        client.off('error', lost);
        // Releasing with an error destroys the connection; keep a listener for its last gasp.
        if (broken) client.on('error', () => {});
        client.release(broken);
      }
    },
    stats: () => ({ total: pool.totalCount, idle: pool.idleCount, waiting: pool.waitingCount }),
    close: () => pool.end(),
  };
}

// Migrations use their own connection because building an index on a large table must not be
// cut short by the request-path timeouts. Also waits for a database that is still starting.
async function runMigrations(url, waitMs) {
  const deadline = Date.now() + waitMs;
  for (;;) {
    const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 3000 });
    client.on('error', () => {});
    try {
      await client.connect();
    } catch (error) {
      await client.end().catch(() => {});
      if (Date.now() > deadline) throw error;
      log.warn('Waiting for PostgreSQL', { error: error.message || error.code });
      await delay(1000);
      continue;
    }
    try {
      await migrate({
        async transaction(fn) {
          await client.query('BEGIN');
          try {
            await fn(client);
            await client.query('COMMIT');
          } catch (error) {
            await client.query('ROLLBACK').catch(() => {});
            throw error;
          }
        },
      });
      return;
    } finally {
      await client.end();
    }
  }
}

/** Apply unapplied files in order. Replicas starting together are serialised by the lock. */
export async function migrate(db) {
  const files = (await readdir(MIGRATIONS)).filter((name) => name.endsWith('.sql')).sort();
  await db.transaction(async (tx) => {
    await tx.query('SELECT pg_advisory_xact_lock(74692457)');
    await tx.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at BIGINT NOT NULL)',
    );
    const { rows } = await tx.query('SELECT name FROM schema_migrations');
    const applied = new Set(rows.map((row) => row.name));
    for (const name of files) {
      if (applied.has(name)) continue;
      const sql = await readFile(new URL(name, MIGRATIONS), 'utf8');
      for (const statement of sql.split(';').filter((s) => s.trim())) await tx.query(statement);
      await tx.query('INSERT INTO schema_migrations(name,applied_at) VALUES($1,$2)', [
        name,
        Date.now(),
      ]);
    }
  });
}
