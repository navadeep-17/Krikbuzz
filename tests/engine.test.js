import test from 'node:test';
import assert from 'node:assert/strict';
import { testDB } from './helpers.js';
import { createEngine } from '../server/engine.js';
import { freshState } from '../server/cricket.js';
import { createAI } from '../server/ai.js';
test('innings loop retains global sequence and restart continues the durable log while AI is unavailable', async (t) => {
  // A separate isolated embedded database; integration tests exercise the real server database.
  const db = await testDB({ embedded: true });
  const emitted = [];
  const ai = createAI({
    provider: {
      enabled: true,
      model: 'test',
      json: async () => {
        throw Error('provider offline');
      },
    },
  });
  let engine = createEngine(db, { publish: async (_id, b) => emitted.push(b) }, ai, {
    interval: 100,
    random: () => 0.5,
  });
  t.after(async () => {
    await engine.close();
    await db.close();
  });
  await engine.seed(0);
  const s = freshState(6);
  s.legalBalls = 119;
  s.runs = 98;
  await db.query('UPDATE matches SET state=$1 WHERE id=$2', [JSON.stringify(s), 'demo']);
  const final = await engine.simulate('demo', true, { runs: 1 });
  assert.ok(final.inningsComplete);
  assert.equal(final.seq, 1);
  const next = await engine.simulate('demo', true, { runs: 4 });
  assert.equal(next.innings, 7);
  assert.equal(next.seq, 2);
  assert.equal(next.state.runs, 4);
  assert.equal(next.state.legalBalls, 1);
  await engine.close();
  engine = createEngine(db, { publish: async (_id, b) => emitted.push(b) }, ai, {
    interval: 100,
    random: () => 0.5,
  });
  await engine.seed(0);
  engine.start();
  const deadline = Date.now() + 1500;
  while (!emitted.some((e) => e.type === 'ball' && e.seq >= 4)) {
    if (Date.now() > deadline) throw Error('Autonomous simulator did not tick');
    await new Promise((r) => setTimeout(r, 20));
  }
  const { rows } = await db.query('SELECT seq FROM balls ORDER BY seq');
  assert.deepEqual(
    rows.map((r) => r.seq),
    Array.from({ length: rows.length }, (_, i) => i + 1),
  );
});
test('two replicas bootstrap a new demo only once', async (t) => {
  const db = await testDB({ embedded: true });
  const ai = {
    enabled: false,
    commentary: async () => ({ text: 'Factual fallback', source: 'template' }),
  };
  const hub = { publish: async () => {} };
  const first = createEngine(db, hub, ai),
    second = createEngine(db, hub, ai);
  t.after(async () => {
    await first.close();
    await second.close();
    await db.close();
  });
  await Promise.all([first.seed(4), second.seed(4)]);
  const {
    rows: [m],
  } = await db.query("SELECT seq FROM matches WHERE id='demo'");
  assert.equal(m.seq, 4);
});
