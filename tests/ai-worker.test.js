import test from 'node:test';
import assert from 'node:assert/strict';
import { testDB } from './helpers.js';
import { createEngine } from '../server/engine.js';
import { createAIWorker } from '../server/ai-worker.js';
import { freshState } from '../server/cricket.js';
test('durable AI recovery, idempotent ownership, early all-out cancellation and persisted summaries', async (t) => {
  const db = await testDB({ embedded: true });
  const published = [];
  const hub = { publish: async (id, event) => published.push(event) };
  const unavailable = {
    enabled: true,
    commentary: async () => ({ text: 'Stored fallback', source: 'template' }),
  };
  const engines = [],
    workers = [];
  t.after(async () => {
    for (const engine of engines) await engine.close();
    for (const worker of workers) await worker.close();
    await db.close();
  });
  const first = createEngine(db, hub, unavailable);
  engines.push(first);
  await first.seed(0);
  await first.simulate('demo', true, { runs: 4 });
  await first.worker.kick();
  await first.close();
  const {
    rows: [retry],
  } = await db.query('SELECT * FROM ai_jobs WHERE seq=1');
  assert.equal(retry.status, 'pending');
  assert.equal(retry.attempts, 1);
  // Emulate a process that died with a leased job. A replacement must reclaim it.
  await db.query(
    "UPDATE ai_jobs SET status='running',owner='dead-worker',lease_until=0 WHERE seq=1",
  );
  const healthy = {
    enabled: true,
    commentary: async () => ({ text: 'Recovered grounded commentary', source: 'ai-assisted' }),
    summary: async (candidates) => ({ highlights: candidates.slice(-3), source: 'ai-assisted' }),
  };
  const replacement = createAIWorker(db, hub, healthy);
  workers.push(replacement);
  await replacement.kick();
  const {
    rows: [done],
  } = await db.query('SELECT * FROM ai_jobs WHERE seq=1');
  assert.equal(done.status, 'done');
  assert.equal(done.attempts, 2);
  const {
    rows: [patched],
  } = await db.query('SELECT payload FROM balls WHERE seq=1');
  assert.equal(patched.payload.commentary, 'Recovered grounded commentary');
  await replacement.kick();
  assert.equal(
    published.filter(
      (e) => e.type === 'commentary' && e.seq === 1 && e.commentarySource === 'ai-assisted',
    ).length,
    1,
  );
  const second = createEngine(db, hub, healthy);
  engines.push(second);
  const s = freshState();
  s.wickets = 9;
  s.legalBalls = 4;
  s.overRuns = 8;
  s.runs = 8;
  await db.query('UPDATE matches SET state=$1 WHERE id=$2', [JSON.stringify(s), 'demo']);
  await db.query(
    "INSERT INTO users(id,email,name,password) VALUES('fan','fan@test.local','Fan','test-only')",
  );
  await db.query(
    "INSERT INTO predictions(id,match_id,user_id,innings,over_no,bucket) VALUES('unplayed','demo','fan',1,2,'11+')",
  );
  const final = await second.simulate('demo', true, { wicket: true, runs: 0 });
  assert.ok(final.inningsComplete);
  const {
    rows: [pick],
  } = await db.query("SELECT * FROM predictions WHERE id='unplayed'");
  assert.equal(pick.cancelled, true);
  assert.equal(pick.points, null);
  await second.worker.kick();
  const {
    rows: [summary],
  } = await db.query('SELECT payload FROM summaries WHERE match_id=$1 AND innings=1', ['demo']);
  assert.equal(summary.payload.highlights.length, 3);
  assert.equal(summary.payload.source, 'ai-assisted');
  await second.close();
  let release, started;
  const waiting = new Promise((resolve) => {
    started = resolve;
  });
  const slow = {
    enabled: true,
    commentary: async () => {
      started();
      return new Promise((resolve) => {
        release = resolve;
      });
    },
  };
  const stale = createEngine(db, hub, slow);
  engines.push(stale);
  await stale.simulate('demo', true, { runs: 1 });
  await waiting;
  await db.query("UPDATE ai_jobs SET owner='expired-process',lease_until=0 WHERE status='running'");
  const rescuer = createAIWorker(db, hub, healthy);
  workers.push(rescuer);
  await rescuer.kick();
  release({ text: 'Stale worker must not overwrite this', source: 'ai-assisted' });
  await stale.worker.kick();
  const {
    rows: [latest],
  } = await db.query('SELECT payload FROM balls ORDER BY seq DESC LIMIT 1');
  assert.equal(latest.payload.commentary, 'Recovered grounded commentary');
});
