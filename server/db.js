import pg from 'pg';
import { readFile } from 'node:fs/promises';
export async function openDB(url = process.env.DATABASE_URL) {
  if (!url)
    throw new Error(
      'DATABASE_URL is required. Start PostgreSQL with docker compose up -d postgres redis.',
    );
  const pool = new pg.Pool({
    connectionString: url,
    max: 12,
    connectionTimeoutMillis: 3000,
    statement_timeout: 3000,
    query_timeout: 4000,
  });
  const db = {
    query: (sql, args = []) => pool.query(sql, args),
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(client);
        await client.query('COMMIT');
        return result;
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
  await migrate(db);
  return db;
}
export async function migrate(db) {
  const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
  await db.transaction(async (tx) => {
    await tx.query('SELECT pg_advisory_xact_lock(74692457)');
    for (const statement of schema.split(';').filter((s) => s.trim())) await tx.query(statement);
  });
}
