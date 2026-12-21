// Local preview when Docker is unavailable. PGlite runs PostgreSQL in WASM.
// Production always uses the external PostgreSQL pool in server/db.js.
import { PGlite } from '@electric-sql/pglite';
import { migrate } from '../server/db.js';
import { createApp } from '../server/app.js';
if (process.env.NODE_ENV === 'production')
  throw new Error('Embedded preview is not a production deployment.');
const pg = new PGlite('./data/preview');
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
const runtime = await createApp({ db });
runtime.server.listen(Number(process.env.PORT || 3000), '0.0.0.0', () =>
  console.log('Local preview: http://localhost:3000 (embedded PostgreSQL, no Redis)'),
);
for (const signal of ['SIGTERM', 'SIGINT'])
  process.on(signal, async () => {
    await runtime.close();
    await db.close();
    process.exit(0);
  });
