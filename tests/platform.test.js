import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { scryptSync } from 'node:crypto';
import { testDB, fan, range, until } from './helpers.js';
import { createApp } from '../server/app.js';
import { taskQueue } from '../server/limits.js';
import { freshState } from '../server/cricket.js';

const ai = {
  enabled: false,
  commentary: async () => ({ text: '', source: 'template' }),
  moderate: async () => true,
};
async function boot(t, options = {}) {
  const db = await testDB({ embedded: true });
  const runtime = await createApp({
    db,
    ai,
    simulate: false,
    seedCount: 0,
    redisURL: '',
    ...options,
  });
  runtime.server.listen(0, '127.0.0.1');
  await once(runtime.server, 'listening');
  const base = `http://127.0.0.1:${runtime.server.address().port}`;
  t.after(async () => {
    await runtime.close();
    await db.close();
  });
  const call = async (path, { body, token, method } = {}) => {
    const r = await fetch(base + path, {
      method: method || (body ? 'POST' : 'GET'),
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body && JSON.stringify(body),
    });
    return { status: r.status, headers: r.headers, body: await r.json() };
  };
  return { db, runtime, base, call, ws: () => base.replace('http', 'ws') };
}
const tally = (results) =>
  results.reduce((o, r) => ({ ...o, [r.status]: (o[r.status] || 0) + 1 }), {});

test('evaluator-style bursts succeed: 50 signups, 50 replays and 50 leaderboard reads at once', async (t) => {
  const { call, runtime } = await boot(t);
  for (let i = 0; i < 12; i++) await runtime.engine.simulate('demo', true);
  const signups = await Promise.all(
    range(1, 50).map((i) =>
      call('/api/auth/signup', {
        body: { email: `f${i}@x.co`, name: `Fan ${i}`, password: 'Password!1' },
      }),
    ),
  );
  assert.deepEqual(tally(signups), { 201: 50 });
  const replays = await Promise.all(
    range(1, 50).map(() => call('/api/matches/demo/balls?since=2')),
  );
  assert.deepEqual(tally(replays), { 200: 50 });
  for (const r of replays)
    assert.deepEqual(
      r.body.balls.map((b) => b.seq),
      range(3, 12),
    );
  const boards = await Promise.all(range(1, 50).map(() => call('/api/matches/demo/leaderboard')));
  assert.deepEqual(tally(boards), { 200: 50 });
});

test('a fan 3,000 balls behind on a slow link gets every one, in order, before live play', async (t) => {
  const { runtime, ws, db } = await boot(t);
  await runtime.engine.simulate('demo', true, { runs: 1 });
  await db.query(
    "INSERT INTO balls(match_id,seq,innings,over_no,payload) SELECT 'demo',g,1,1,jsonb_set(b.payload,'{seq}',to_jsonb(g)) FROM balls b,generate_series(2,3000) g WHERE b.seq=1",
  );
  await db.query('UPDATE matches SET seq=3000');
  const slow = fan(ws, 0);
  await once(slow.ws, 'open');
  slow.ws.pause();
  await new Promise((r) => setTimeout(r, 300));
  await runtime.engine.simulate('demo', true, { runs: 4 });
  slow.ws.resume();
  await runtime.engine.simulate('demo', true, { runs: 6 });
  await until(() => slow.seq === 3002, 15000, 'full replay');
  assert.deepEqual(slow.seen, range(1, 3002));
  assert.deepEqual(slow.codes, [], 'a slow but healthy reader is never dropped');
  const latestOnly = fan(() => `${ws()}`, '');
  latestOnly.stop();
});

test('a full two-innings match is played, decided and rolled over with stored history', async (t) => {
  const { runtime, call, db } = await boot(t);
  const seqs = [];
  let final;
  for (let i = 0; i < 700; i++) {
    const ball = await runtime.engine.simulate('demo', true);
    seqs.push(ball.seq);
    if (ball.innings === 3) break;
    if (ball.innings === 2 && ball.inningsComplete) final = ball;
  }
  assert.deepEqual(seqs, range(1, seqs.length));
  assert.ok(final.state.result.text);
  const [first, second] = [
    (await call('/api/matches/demo/innings/1')).body,
    (await call('/api/matches/demo/innings/2')).body,
  ];
  assert.equal(second.state.target, first.state.runs + 1);
  assert.ok(first.complete && second.complete);
  assert.equal(
    first.deliveries.reduce((n, b) => n + b.runs, 0),
    first.state.runs,
  );
  assert.equal((await call('/api/matches/demo/innings/99')).status, 404);
  const { summaries } = (await call('/api/matches/demo/summaries')).body;
  assert.equal(summaries.length, 2);
  for (const s of summaries) assert.equal(s.highlights.length, 3);
  assert.equal(summaries[0].headline, final.state.result.text);
  const live = (await call('/api/matches')).body.matches[0];
  assert.equal(live.state.matchNo, 2);
  assert.ok(!('attack' in live.teams[0]), 'the bowling plan stays private');
  // Walk the whole history through bounded pages.
  let before,
    pages = [];
  do {
    const page = (
      await call(`/api/matches/demo/commentary?limit=60${before ? `&before=${before}` : ''}`)
    ).body;
    pages.push(...page.deliveries.map((d) => d.seq));
    before = page.more && page.deliveries.at(-1).seq;
  } while (before);
  assert.deepEqual(pages.reverse(), seqs);
  const wickets = (await call('/api/matches/demo/commentary?filter=wickets')).body.deliveries;
  assert.ok(wickets.length && wickets.every((d) => d.wicket));
  assert.equal((await call('/api/matches/demo/commentary?filter=x')).status, 400);
  void db;
});

test('a legacy database with an innings in progress upgrades without inventing a target', async (t) => {
  const { db, runtime } = await boot(t);
  // The exact shape stored by the previous release.
  const legacy = {
    innings: 6,
    batting: 1,
    runs: 150,
    wickets: 3,
    legalBalls: 118,
    striker: 2,
    nonStriker: 4,
    nextBatter: 5,
    batters: {
      'Mitchell Marsh': {
        name: 'Mitchell Marsh',
        runs: 150,
        balls: 118,
        fours: 1,
        sixes: 0,
        out: false,
      },
    },
    bowlers: {},
    overRuns: 4,
    extras: { wide: 0, noBall: 0 },
    lastOver: null,
    deliveryOver: 20,
    overs: '19.4',
    runRate: 7.6,
  };
  await db.query('UPDATE matches SET state=$1', [JSON.stringify(legacy)]);
  await runtime.engine.simulate('demo', true, { runs: 1 });
  const end = await runtime.engine.simulate('demo', true, { runs: 1 });
  assert.ok(end.inningsComplete);
  assert.equal(end.state.result ?? null, null);
  const next = await runtime.engine.simulate('demo', true, { runs: 0 });
  assert.deepEqual(
    [next.innings, next.state.matchNo, next.state.leg, next.state.target],
    [7, 4, 1, null],
  );
});

test('leaderboard ties share a rank, personal standing works beyond the visible rows', async (t) => {
  const { call, db, runtime } = await boot(t);
  await runtime.engine.simulate('demo', true, { runs: 1 });
  const me = (
    await call('/api/auth/signup', {
      body: { email: 'me@x.co', name: 'Zed Last', password: 'Password!1' },
    })
  ).body;
  await db.query(
    "INSERT INTO users(id,email,name,password,name_approved) SELECT 'u'||g,'u'||g||'@t','Fan '||lpad(g::text,3,'0'),'x',TRUE FROM generate_series(1,60) g",
  );
  await db.query(
    "INSERT INTO predictions(id,match_id,user_id,innings,over_no,bucket,points,actual) SELECT 'p'||g,'demo','u'||g,1,1,'0-5',10,'0-5' FROM generate_series(1,60) g",
  );
  await db.query(
    "INSERT INTO predictions(id,match_id,user_id,innings,over_no,bucket,points,actual) VALUES('mine','demo',$1,1,1,'11+',0,'0-5')",
    [me.user.id],
  );
  const { leaderboard } = (await call('/api/matches/demo/leaderboard')).body;
  assert.equal(leaderboard.length, 50);
  assert.ok(leaderboard.every((r) => r.rank === 1 && r.accuracy === 100));
  assert.equal(leaderboard[0].name, 'Fan 001');
  const mine = (await call('/api/matches/demo/predictions', { token: me.token })).body;
  assert.deepEqual([mine.standing.rank, mine.standing.points, mine.players], [61, 0, 61]);
});

test('signup survives a moderation outage with the name withheld; old hashes upgrade on login', async (t) => {
  const outage = {
    ...ai,
    enabled: true,
    moderateName: async () => {
      throw Error('down');
    },
    moderate: async () => {
      throw Error('down');
    },
  };
  const { call, db } = await boot(t, { ai: outage });
  const made = await call('/api/auth/signup', {
    body: { email: 'a@x.co', name: 'New Fan', password: 'Password!1' },
  });
  assert.equal(made.status, 201);
  const user = (await db.query("SELECT * FROM users WHERE email='a@x.co'")).rows[0];
  assert.equal(user.name_approved, false);
  assert.equal(
    (await call('/api/matches/demo/chat', { token: made.body.token, body: { text: 'hi' } })).status,
    503,
  );
  await db.query('UPDATE users SET password=$1', [
    `aa:${scryptSync('Password!1', 'aa', 64).toString('hex')}`,
  ]);
  const login = { email: 'a@x.co', password: 'Password!1' };
  assert.equal((await call('/api/auth/login', { body: login })).status, 200);
  assert.match((await db.query('SELECT password FROM users')).rows[0].password, /^scrypt:32768:/);
  const second = (await call('/api/auth/login', { body: login })).body.token;
  assert.equal(
    (await call('/api/auth/logout', { token: second, body: { everywhere: true } })).status,
    200,
  );
  assert.equal((await call('/api/auth/me', { token: made.body.token })).status, 401);
  const guesses = await Promise.all(
    range(1, 12).map(() => call('/api/auth/login', { body: { ...login, password: 'nope-nope' } })),
  );
  assert.ok(
    guesses.some((r) => r.status === 429),
    'password guessing on one account is slowed',
  );
});

test('simulated cadence stays under three seconds even when configured at three', async (t) => {
  const { runtime, db } = await boot(t, { interval: 3000 });
  await runtime.engine.simulate('demo');
  const { next_ball_at } = (await db.query('SELECT next_ball_at FROM matches')).rows[0];
  assert.ok(Number(next_ball_at) - Date.now() <= 2900);
  assert.equal(await runtime.engine.simulate('demo'), null, 'not due yet');
  assert.equal(freshState().target, null);
});

test('queued work never exceeds its limit and keeps going after a failure', async () => {
  const run = taskQueue(2);
  let active = 0,
    peak = 0;
  const results = await Promise.allSettled(
    range(1, 20).map((i) =>
      run(async () => {
        peak = Math.max(peak, ++active);
        await new Promise((r) => setTimeout(r, 2));
        active--;
        if (i % 5 === 0) throw Error('boom');
        return i;
      }),
    ),
  );
  assert.equal(peak, 2);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 16);
});

test('security headers, malformed bodies and unknown routes are handled cleanly', async (t) => {
  const { call, base } = await boot(t);
  const ok = await call('/api/health');
  const csp = ok.headers.get('content-security-policy');
  assert.doesNotMatch(csp, /unsafe-inline/);
  assert.equal(ok.headers.get('x-content-type-options'), 'nosniff');
  const bad = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{oops',
  });
  assert.equal(bad.status, 400);
  const huge = await call('/api/auth/login', { body: { email: 'x'.repeat(9000) } });
  assert.equal(huge.status, 413);
  assert.equal((await call('/api/nothing')).status, 404);
});
