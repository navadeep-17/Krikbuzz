import test from 'node:test';
import assert from 'node:assert/strict';
import { testDB } from './helpers.js';
import { maintain } from '../server/maintenance.js';
import { streamBalls } from '../server/replay.js';
import { Writable } from 'node:stream';
test('streamed replay is ordered and bounded by its starting watermark', async () => {
  let queries = 0,
    max = 0;
  let output = '';
  const db = {
    query: async (_sql, [_match, cursor, watermark, size]) => {
      queries++;
      max = Math.max(max, size);
      return {
        rows: Array.from({ length: Math.min(size, watermark - cursor) }, (_, i) => ({
          seq: cursor + i + 1,
          payload: { seq: cursor + i + 1 },
        })),
      };
    },
  };
  const res = new Writable({
    highWaterMark: 32,
    write(chunk, _encoding, done) {
      output += chunk;
      setImmediate(done);
    },
  });
  res.type = () => res;
  await streamBalls(db, {}, res, 'demo', 0, 1025, { batchSize: 100 });
  await new Promise((resolve) => (res.writableFinished ? resolve() : res.once('finish', resolve)));
  assert.equal(queries, 11);
  assert.equal(max, 100);
  assert.deepEqual(
    JSON.parse(output).balls.map((b) => b.seq),
    Array.from({ length: 1025 }, (_, i) => i + 1),
  );
});
test('maintenance removes only expired sessions and completed old jobs, retaining history and failed work', async (t) => {
  const db = await testDB({ embedded: true });
  t.after(() => db.close());
  await db.query("INSERT INTO matches(id,state) VALUES('demo','{}')");
  for (let seq = 1; seq <= 3; seq++)
    await db.query(
      "INSERT INTO balls(match_id,seq,innings,over_no,payload) VALUES('demo',$1,1,1,'{}')",
      [seq],
    );
  await db.query(
    "INSERT INTO ai_jobs(match_id,seq,kind,status,finished_at) VALUES('demo',1,'commentary','done',0),('demo',2,'commentary','failed',0),('demo',3,'commentary','pending',NULL)",
  );
  await maintain(db, 172800000);
  assert.equal((await db.query('SELECT * FROM balls')).rows.length, 3);
  assert.deepEqual(
    (await db.query('SELECT status FROM ai_jobs ORDER BY seq')).rows.map((r) => r.status),
    ['failed', 'pending'],
  );
});
