import { PGlite } from '@electric-sql/pglite';
import { migrate, openDB } from '../server/db.js';
export async function testDB({ embedded = false } = {}) {
  if (process.env.TEST_DATABASE_URL && !embedded) return openDB(process.env.TEST_DATABASE_URL);
  const pg = new PGlite();
  let queue = Promise.resolve();
  const serial = (fn) => {
    const p = queue.then(fn);
    queue = p.catch(() => {});
    return p;
  };
  const db = {
    query: (sql, args) => serial(() => pg.query(sql, args)),
    transaction: (fn) => serial(() => pg.transaction((tx) => fn(tx))),
    close: () => serial(() => pg.close()),
  };
  await migrate(db);
  return db;
}
