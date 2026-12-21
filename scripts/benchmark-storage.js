import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';
import { delivery, freshState } from '../server/cricket.js';
import { writeFile } from 'node:fs/promises';
const embedded = !process.env.BENCH_DATABASE_URL;
const count = Number(process.env.BENCH_ROWS || (embedded ? 100000 : 1400000));
if (!Number.isInteger(count) || count < 1000 || count > 2000000)
  throw Error('BENCH_ROWS must be 1000–2000000');
const db = embedded
  ? new PGlite()
  : new pg.Client({ connectionString: process.env.BENCH_DATABASE_URL });
if (!embedded) await db.connect();
try {
  // Session-local temporary tables avoid altering production tables, even if the URL is wrong.
  await db.query(
    'CREATE TEMP TABLE bench_balls(match_id TEXT,seq INTEGER,innings INTEGER,over_no INTEGER,payload JSONB,PRIMARY KEY(match_id,seq))',
  );
  await db.query('CREATE INDEX bench_innings ON bench_balls(match_id,innings,seq DESC)');
  const samples = [];
  let state = freshState();
  for (let i = 1; i <= 120; i++) {
    const b = delivery(state, { runs: [0, 1, 2, 4, 6][i % 5] }, i);
    samples.push(b);
    state = b.state;
  }
  const jsonBytes = samples.map((b) => Buffer.byteLength(JSON.stringify(b)));
  const started = performance.now();
  for (let offset = 0; offset < count; offset += 10000) {
    await db.query(
      "INSERT INTO bench_balls SELECT 'demo',n,((n-1)/120)+1,((n-1)%120)/6+1,($1::jsonb->((n-1)%120))||jsonb_build_object('seq',n,'innings',((n-1)/120)+1) FROM generate_series($2::int,$3::int)n",
      [JSON.stringify(samples), offset + 1, Math.min(count, offset + 10000)],
    );
  }
  await db.query('ANALYZE bench_balls');
  const plans = {};
  for (const [name, sql, args] of [
    [
      'tailReplay',
      'SELECT payload FROM bench_balls WHERE match_id=$1 AND seq>$2 ORDER BY seq LIMIT 250',
      ['demo', count - 500],
    ],
    [
      'startReplay',
      'SELECT payload FROM bench_balls WHERE match_id=$1 AND seq>$2 ORDER BY seq LIMIT 250',
      ['demo', 0],
    ],
    [
      'previousInnings',
      'SELECT payload FROM bench_balls WHERE match_id=$1 AND innings=$2 ORDER BY seq DESC LIMIT 1',
      ['demo', Math.floor(count / 120) - 1],
    ],
  ])
    plans[name] = (await db.query('EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) ' + sql, args)).rows[0][
      'QUERY PLAN'
    ];
  const sizes = (
    await db.query(
      "SELECT pg_relation_size('bench_balls')::float8 AS heap_bytes,pg_indexes_size('bench_balls')::float8 AS index_bytes,pg_total_relation_size('bench_balls')::float8 AS total_bytes,AVG(pg_column_size(payload))::float8 AS average_payload_bytes FROM bench_balls",
    )
  ).rows[0];
  const mean = jsonBytes.reduce((a, b) => a + b, 0) / jsonBytes.length;
  const report = {
    engine: embedded ? 'PGlite embedded PostgreSQL (not a production timing claim)' : 'PostgreSQL',
    records: count,
    insertAndAnalyzeMs: Math.round(performance.now() - started),
    sizes,
    projection1400000: {
      totalBytes: Math.round((sizes.total_bytes / count) * 1400000),
      uncompressedWireBytes: Math.round(mean * 1400000),
      caveat:
        'Linear projection from synthetic no-wicket innings; real data, bloat, WAL and replicas differ.',
    },
    plans,
  };
  console.log(JSON.stringify(report, null, 2));
  if (process.env.BENCH_REPORT)
    await writeFile(process.env.BENCH_REPORT, JSON.stringify(report, null, 2) + '\n');
} finally {
  if (embedded) await db.close();
  else await db.end();
}
