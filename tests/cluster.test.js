// Two real server processes on real PostgreSQL and Redis, with dependency outages injected at
// the TCP level. Skipped unless TEST_DATABASE_URL and TEST_REDIS_URL are set (always in CI).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fan, faultProxy, hasInfrastructure, range, scratchDatabase, until } from './helpers.js';

const options = { skip: !hasInfrastructure, timeout: 90000 };
let nextPort = 4300 + (process.pid % 500);
async function start(t, env) {
  const port = nextPort++;
  const child = spawn(process.execPath, ['server/index.js'], {
    env: {
      ...process.env,
      NODE_ENV: 'test',
      PORT: String(port),
      SIM_INTERVAL_MS: '300',
      GEMINI_API_KEY: '',
      AI_API_KEY: '',
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (d) => (output += d));
  child.stderr.on('data', (d) => (output += d));
  t.after(() => child.kill('SIGKILL'));
  const http = `http://127.0.0.1:${port}`;
  await until(
    () => {
      if (child.exitCode !== null) throw Error(`Server exited: ${output}`);
      return fetch(`${http}/api/health`).then(
        (r) => r.ok,
        () => false,
      );
    },
    20000,
    'server start',
  );
  return { child, http, ws: http.replace('http', 'ws'), output: () => output };
}
const current = async (http) => (await (await fetch(`${http}/api/matches`)).json()).matches[0].seq;
const contiguous = (f, from) => assert.deepEqual(f.seen, range(from + 1, f.seq));
const post = (url, body, token) =>
  fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify(body),
  }).then(async (r) => ({ status: r.status, body: await r.json() }));

test(
  'two processes share one match: no duplicates, events cross over, a crash is invisible',
  options,
  async (t) => {
    const DATABASE_URL = await scratchDatabase(t),
      REDIS_URL = process.env.TEST_REDIS_URL;
    const [a, b] = await Promise.all([
      start(t, { DATABASE_URL, REDIS_URL }),
      start(t, { DATABASE_URL, REDIS_URL }),
    ]);
    const from = await current(a.http);
    const onA = range(1, 10).map(() => fan(() => a.ws, from));
    const onB = range(1, 10).map(() => fan(() => b.ws, from));
    t.after(() => [...onA, ...onB].forEach((f) => f.stop()));
    await until(
      () => [...onA, ...onB].every((f) => f.seen.length >= 8),
      10000,
      'shared deliveries',
    );
    for (const f of [...onA, ...onB]) contiguous(f, from);

    // Same account on both replicas, racing the same pick.
    const { body: session } = await post(`${a.http}/api/auth/signup`, {
      email: 'race@x.co',
      name: 'Race Fan',
      password: 'Password!1',
    });
    let statuses;
    await until(async () => {
      const open = (await (await fetch(`${a.http}/api/matches`)).json()).matches[0].state
        .predictionWindow;
      const pick = { ...open, bucket: '6-10' };
      const results = await Promise.all(
        range(1, 10).map((i) =>
          post(`${i % 2 ? a.http : b.http}/api/matches/demo/predictions`, pick, session.token),
        ),
      );
      statuses = results.map((r) => r.status);
      return statuses.includes(201);
    });
    assert.equal(statuses.filter((s) => s === 201).length, 1);
    await post(`${a.http}/api/matches/demo/chat`, { text: 'Hello from A' }, session.token);
    await until(() => onB.every((f) => f.events.some((e) => e.type === 'chat')), 3000, 'chat on B');
    await until(
      () => onB.every((f) => f.events.some((e) => e.type === 'leaderboard' && e.leaderboard)),
      8000,
      'standings on B',
    );

    // Kill one replica without warning. The survivor keeps the match going and its fans, plus
    // the fans who fail over to it, see an unbroken sequence.
    a.child.kill('SIGKILL');
    await once(a.child, 'exit');
    const moved = onA.map((f) => fan(() => b.ws, f.seq));
    t.after(() => moved.forEach((f) => f.stop()));
    const before = onB[0].seq;
    await until(() => [...moved, ...onB].every((f) => f.seq >= before + 8), 10000, 'failover');
    onB.forEach((f) => contiguous(f, from));
    moved.forEach((f, i) => contiguous(f, onA[i].seq));
  },
);

test(
  'Redis outage: play, reads, auth and chat carry on, and pub/sub rejoins',
  options,
  async (t) => {
    const DATABASE_URL = await scratchDatabase(t);
    const redis = await faultProxy(process.env.TEST_REDIS_URL);
    t.after(() => redis.close());
    redis.cut(); // Redis is already down when the first replica boots.
    const a = await start(t, { DATABASE_URL, REDIS_URL: redis.url });
    const b = await start(t, { DATABASE_URL, REDIS_URL: redis.url });
    const from = await current(a.http);
    const fans = [a, b].flatMap((s) => range(1, 5).map(() => fan(() => s.ws, from)));
    t.after(() => fans.forEach((f) => f.stop()));
    await until(() => fans.every((f) => f.seen.length >= 8), 10000, 'play without Redis');
    const signup = await post(`${a.http}/api/auth/signup`, {
      email: 'r@x.co',
      name: 'Redis Fan',
      password: 'Password!1',
    });
    assert.equal(signup.status, 201);
    assert.equal(
      (await post(`${a.http}/api/matches/demo/chat`, { text: 'still here' }, signup.body.token))
        .status,
      201,
    );
    const degraded = await (await fetch(`${a.http}/api/readiness`)).json();
    assert.deepEqual([degraded.status, degraded.redis.ready], ['ok', false]);
    // Balls repaired from PostgreSQL are routine: only the first catch-up may announce itself.
    for (const f of fans)
      assert.ok(f.events.filter((e) => e.type === 'replay_complete').length <= 1);
    redis.restore();
    await until(
      async () => (await (await fetch(`${b.http}/api/readiness`)).json()).redis.ready,
      15000,
      'Redis rejoin',
    );
    await until(
      async () => (await (await fetch(`${a.http}/api/readiness`)).json()).redis.ready,
      15000,
      'Redis rejoin',
    );
    await until(
      () => fans.slice(5).every((f) => f.events.some((e) => e.type === 'resync')),
      5000,
      'resync',
    );
    await until(
      async () => {
        await post(
          `${a.http}/api/matches/demo/chat`,
          { text: `back ${Date.now()}` },
          signup.body.token,
        );
        return fans
          .slice(5)
          .every((f) => f.events.some((e) => e.type === 'chat' && /back/.test(e.message.text)));
      },
      15000,
      'cross-replica chat after recovery',
    );
    fans.forEach((f) => contiguous(f, from));
  },
);

test(
  'PostgreSQL outage: the process survives, health reports it, and no sequence is lost',
  options,
  async (t) => {
    const database = await faultProxy(await scratchDatabase(t));
    t.after(() => database.close());
    const a = await start(t, { DATABASE_URL: database.url, REDIS_URL: process.env.TEST_REDIS_URL });
    const from = await current(a.http);
    const fans = range(1, 10).map(() => fan(() => a.ws, from, { reconnect: true }));
    t.after(() => fans.forEach((f) => f.stop()));
    await until(() => fans.every((f) => f.seen.length >= 4), 8000, 'play');
    database.cut();
    await until(
      async () => (await fetch(`${a.http}/api/health`)).status === 503,
      8000,
      'health to fail',
    );
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(a.child.exitCode, null, a.output());
    database.restore();
    const paused = fans[0].seq;
    await until(() => fans.every((f) => f.seq >= paused + 6), 15000, 'play to resume');
    fans.forEach((f) => contiguous(f, from));
    assert.equal((await fetch(`${a.http}/api/health`)).status, 200);
  },
);
