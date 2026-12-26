import { createRedisBudget } from '../server/ai-budget.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { testDB } from './helpers.js';
import { createApp } from '../server/app.js';
import { freshState } from '../server/cricket.js';
const mockAI = {
  enabled: true,
  model: 'test-only',
  commentary: async (b) => ({ text: `Delivery ${b.seq}`, source: 'test' }),
  moderate: async (text) => !text.includes('abuse'),
  intent: async (q) => (/top scorer/i.test(q) ? 'top_scorer' : 'unsupported'),
};
test('API contract, roles, prediction races, chat, grounding, replay and 50-client fan-out', async (t) => {
  const db = await testDB();
  // Isolate the integration database when used in CI.
  await db.query('TRUNCATE summaries,chat,predictions,balls,sessions,matches,users CASCADE');
  const runtime = await createApp({
    db,
    ai: mockAI,
    simulate: false,
    seedCount: 0,
    redisURL: process.env.TEST_REDIS_URL,
  });
  runtime.server.listen(0, '127.0.0.1');
  await once(runtime.server, 'listening');
  const base = `http://127.0.0.1:${runtime.server.address().port}`;
  const clients = [];
  t.after(async () => {
    clients.forEach((ws) => ws.terminate());
    await runtime.close();
    await db.close();
  });
  const call = async (path, body, token, method) => {
    const r = await fetch(base + path, {
      method: method || (body ? 'POST' : 'GET'),
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, ...(await r.json()) };
  };
  assert.equal((await call('/api/health')).status, 'ok');
  const signup = await call('/api/auth/signup', {
    email: 'fan@example.com',
    name: 'Test Fan',
    password: 'TestCricket!123',
    role: 'admin',
  });
  assert.equal(signup.user.role, 'fan');
  const token = signup.token;
  assert.ok(token);
  assert.equal(
    (await call('/api/auth/login', { email: 'fan@example.com', password: 'wrong' })).status,
    401,
  );
  assert.ok(
    (await call('/api/auth/login', { email: 'fan@example.com', password: 'TestCricket!123' }))
      .token,
  );
  assert.equal((await call('/api/matches/demo/simulate', {})).status, 401);
  assert.equal((await call('/api/matches/demo/simulate', {}, token)).status, 403);
  assert.equal((await call('/api/matches/nope/balls')).status, 404);
  assert.equal((await call('/api/admin/diagnostics', undefined, token)).status, 403);
  assert.equal(
    (await call('/api/matches/demo/predictions', { innings: -1, over: 1, bucket: '0-5' }, token))
      .status,
    400,
  );
  assert.equal((await call('/api/matches/demo/balls?since=-1')).status, 400);
  assert.equal((await call('/api/matches')).matches[0].id, 'demo');
  const picks = await Promise.all([
    call('/api/matches/demo/predictions', { innings: 1, over: 1, bucket: '6-10' }, token),
    call('/api/matches/demo/predictions', { innings: 1, over: 1, bucket: '0-5' }, token),
  ]);
  assert.deepEqual(picks.map((p) => p.status).sort(), [201, 409]);
  for (let i = 0; i < 6; i++) await runtime.engine.simulate('demo', true, { runs: 1 });
  const leaderboard = await call('/api/matches/demo/leaderboard');
  assert.ok([3, 10].includes(leaderboard.leaderboard[0].points));
  assert.equal(
    (await call('/api/matches/demo/predictions', { innings: 1, over: 1, bucket: '6-10' }, token))
      .status,
    409,
  );
  assert.equal(
    (await call('/api/matches/demo/predictions', { innings: 1, over: 2, bucket: '11+' }, token))
      .status,
    201,
  );
  // First delivery of an over is a wide: that over must lock immediately.
  await runtime.engine.simulate('demo', true, { runs: 1, extra: 'wide' });
  const other = await call('/api/auth/signup', {
    email: 'other@example.com',
    name: 'Other Fan',
    password: 'TestCricket!123',
  });
  assert.equal(
    (
      await call(
        '/api/matches/demo/predictions',
        { innings: 1, over: 2, bucket: '6-10' },
        other.token,
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await call(
        '/api/matches/demo/predictions',
        { innings: 1, over: 3, bucket: '6-10' },
        other.token,
      )
    ).status,
    201,
  );
  assert.equal((await call('/api/matches/demo/chat', { text: 'abuse' }, token)).status, 422);
  const messages = await Promise.all(
    Array.from({ length: 6 }, (_, i) =>
      call('/api/matches/demo/chat', { text: `Good cricket ${i}` }, token),
    ),
  );
  assert.equal(messages.filter((r) => r.status === 201).length, 5);
  assert.equal(messages.filter((r) => r.status === 429).length, 1);
  const answer = await call('/api/matches/demo/ask', { question: 'Who is the top scorer?' }, token);
  assert.match(answer.answer, /3 runs/);
  assert.equal(answer.asOfSeq, 7);
  assert.match(
    (await call('/api/matches/demo/ask', { question: 'Who won yesterday?' }, token)).answer,
    /enough data/,
  );
  const open = async (since) => {
    const ws = new WebSocket(base.replace('http', 'ws') + `/ws?matchId=demo&since=${since}`);
    const seen = [];
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw);
      if (msg.type === 'ball') seen.push(msg);
    });
    clients.push(ws);
    await once(ws, 'open');
    return { ws, seen };
  };
  const snapshot = await call('/api/matches/demo?recent=1');
  assert.deepEqual(
    snapshot.recent.map((b) => b.seq),
    [1, 2, 3, 4, 5, 6, 7],
  );
  assert.equal(snapshot.recent.at(-1).seq, snapshot.seq);
  assert.deepEqual(snapshot.recent.at(-1).state, { runs: 7, wickets: 0 });
  assert.equal((await call('/api/matches/demo')).recent, undefined);
  const replay = await open(2);
  const until = async (fn) => {
    const deadline = Date.now() + 5000;
    while (!fn()) {
      if (Date.now() > deadline) throw new Error('Timed out waiting for WebSocket');
      await new Promise((r) => setTimeout(r, 10));
    }
  };
  await until(() => replay.seen.length === 5);
  assert.deepEqual(
    replay.seen.map((b) => b.seq),
    [3, 4, 5, 6, 7],
  );
  const fans = await Promise.all(Array.from({ length: 50 }, () => open(7)));
  const started = performance.now();
  await runtime.engine.simulate('demo', true, { runs: 4 });
  await until(() => fans.every((f) => f.seen.length === 1));
  assert.ok(performance.now() - started < 1000);
  assert.ok(fans.every((f) => f.seen[0].seq === 8));
  assert.deepEqual(
    (await call('/api/matches/demo/balls?since=5')).balls.map((b) => b.seq),
    [6, 7, 8],
  );
  // Commit-without-publish recovery uses the durable log within the 500ms polling interval.
  const savedPublish = runtime.hub.publish;
  runtime.hub.publish = async () => {};
  const recoveryStart = performance.now();
  await runtime.engine.simulate('demo', true, { runs: 0 });
  await until(() => fans.every((f) => f.seen.at(-1).seq === 9));
  assert.ok(performance.now() - recoveryStart < 1000);
  runtime.hub.publish = savedPublish;
  // During replay, new live balls are drained in sequence, without duplicates.
  const racing = await open(0);
  await runtime.engine.simulate('demo', true, { runs: 1 });
  await until(() => racing.seen.at(-1)?.seq === 10);
  assert.deepEqual(
    racing.seen.map((b) => b.seq),
    Array.from({ length: 10 }, (_, i) => i + 1),
  );
  if (process.env.TEST_REDIS_URL) {
    const budget = createRedisBudget(runtime.hub.redis, { prefix: `ai:integration:${Date.now()}` });
    const admissions = await Promise.allSettled([budget(1), budget(1), budget(1)]);
    assert.equal(admissions.filter((r) => r.status === 'fulfilled').length, 1);
    const replica = await createApp({
      db,
      ai: mockAI,
      simulate: false,
      seedCount: 0,
      redisURL: process.env.TEST_REDIS_URL,
    });
    replica.server.listen(0, '127.0.0.1');
    await once(replica.server, 'listening');
    try {
      const chatEvent = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('No cross-replica Redis chat event')), 2000);
        fans[0].ws.on('message', (raw) => {
          const m = JSON.parse(raw);
          if (m.type === 'chat' && m.message.text === 'Across replicas') {
            clearTimeout(timer);
            resolve(m);
          }
        });
      });
      await fetch(`http://127.0.0.1:${replica.server.address().port}/api/matches/demo/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${other.token}` },
        body: JSON.stringify({ text: 'Across replicas' }),
      });
      await chatEvent;
      await replica.engine.simulate('demo', true, { runs: 2 });
      await until(() => fans.every((f) => f.seen.at(-1).seq === 11));
      await db.query('UPDATE matches SET next_ball_at=0 WHERE id=$1', ['demo']);
      const concurrentTicks = await Promise.all([
        runtime.engine.simulate('demo'),
        replica.engine.simulate('demo'),
      ]);
      assert.equal(concurrentTicks.filter(Boolean).length, 1);
      await until(() => fans.every((f) => f.seen.at(-1).seq === 12));
    } finally {
      await replica.close();
    }
  }
  // Server-side role grant is honored; client-supplied role was ignored above.
  await db.query('UPDATE users SET role=$1 WHERE id=$2', ['admin', signup.user.id]);
  assert.equal((await call('/api/matches/demo/simulate', {}, token)).status, 200);
  const diagnostics = await call('/api/admin/diagnostics', undefined, token);
  assert.ok(diagnostics.ai.jobs);
  const readiness = await call('/api/readiness');
  assert.equal(readiness.status, 'ok');
  assert.ok(readiness.demo.fresh);
  await db.query(
    "UPDATE balls SET payload=jsonb_set(payload,'{createdAt}',$1::jsonb) WHERE match_id='demo' AND seq=(SELECT seq FROM matches WHERE id='demo')",
    [JSON.stringify(new Date(Date.now() - 60000).toISOString())],
  );
  const stale = await fetch(base + '/api/readiness');
  assert.equal(stale.status, 503);
  assert.equal((await stale.json()).demo.fresh, false);
  assert.equal((await call('/api/health')).status, 'ok');
});
