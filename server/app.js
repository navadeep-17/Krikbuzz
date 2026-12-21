import { predictionWindow } from '../shared/predictions.js';
import express from 'express';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { createHub } from './hub.js';
import { createEngine } from './engine.js';
import { createAI, fallbackIntent } from './ai.js';
import { createProvider } from './provider.js';
import { createRedisBudget } from './ai-budget.js';
import { digest, hashPassword, verifyPassword, publicUser, issueSession } from './auth.js';
import { TEAMS, overs } from './cricket.js';
const fail = (status, message) => Object.assign(new Error(message), { status, expose: true });
const textInput = (value, min, max) =>
  typeof value === 'string' && value.trim().length >= min && value.trim().length <= max;
export async function createApp({
  db,
  ai,
  redisURL = process.env.REDIS_URL,
  simulate = true,
  seedCount = 42,
  interval = Number(process.env.SIM_INTERVAL_MS || 2500),
  random,
} = {}) {
  if (!Number.isFinite(interval) || interval < 100)
    throw new Error('SIM_INTERVAL_MS must be a number of at least 100 milliseconds.');
  const app = express();
  const server = createServer(app);
  app.disable('x-powered-by');
  // Railway terminates TLS. Use only one trusted proxy, never arbitrary X-Forwarded-For.
  if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy':
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws: wss:; img-src 'self' data:; font-src 'self'; base-uri 'self'; frame-ancestors 'none'",
    });
    next();
  });
  app.use(express.json({ limit: '8kb' }));
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  const hub = await createHub(server, db, redisURL);
  ai ??= createAI({
    provider: createProvider({ budget: redisURL ? createRedisBudget(hub.redis) : undefined }),
  });
  const engine = createEngine(db, hub, ai, {
    interval: Math.max(100, Math.min(interval, 3000)),
    random,
  });
  await engine.seed(seedCount);
  if (simulate) engine.start();
  const windows = new Map();
  const rate = (prefix, limit, ms) => async (req, _res, next) => {
    try {
      const key = `rate:${prefix}:${req.user?.id || req.ip}:${Math.floor(Date.now() / ms)}`;
      let count;
      if (hub.redis?.isReady) {
        count = await hub.redis.eval(
          "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('PEXPIRE',KEYS[1],ARGV[1]) end; return n",
          { keys: [key], arguments: [String(ms)] },
        );
      } else {
        if (windows.size > 5000) windows.clear();
        count = (windows.get(key) || 0) + 1;
        windows.set(key, count);
      }
      if (count > limit) return next(fail(429, 'Too many requests. Please try again shortly.'));
      next();
    } catch {
      next(fail(503, 'Rate limiter unavailable. Please retry.'));
    }
  };
  async function auth(req, _res, next) {
    try {
      const token = req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
      if (!token) throw fail(401, 'Sign in to join the action.');
      const {
        rows: [user],
      } = await db.query(
        'SELECT u.* FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token=$1 AND s.expires>$2',
        [digest(token), Date.now()],
      );
      if (!user) throw fail(401, 'Your session expired. Please sign in again.');
      req.user = user;
      next();
    } catch (e) {
      next(e);
    }
  }
  async function match(req, _res, next) {
    try {
      const {
        rows: [m],
      } = await db.query(
        'SELECT m.*,b.over_no AS last_over FROM matches m LEFT JOIN balls b ON b.match_id=m.id AND b.seq=m.seq WHERE m.id=$1',
        [req.params.id],
      );
      if (!m) throw fail(404, 'Match not found');
      req.match = m;
      next();
    } catch (e) {
      next(e);
    }
  }
  app.get('/api/health', async (_req, res) => {
    try {
      await db.query('SELECT 1');
      res.json({ status: 'ok' });
    } catch {
      res.status(503).json({ status: 'unavailable' });
    }
  });
  // Separate from the required liveness contract: this catches a stalled simulator.
  app.get('/api/readiness', async (_req, res) => {
    try {
      const {
        rows: [latest],
      } = await db.query(
        "SELECT m.seq,b.payload->>'createdAt' AS last_ball_at FROM matches m LEFT JOIN balls b ON b.match_id=m.id AND b.seq=m.seq WHERE m.id='demo'",
      );
      const age = latest?.last_ball_at
        ? Math.max(0, Date.now() - Date.parse(latest.last_ball_at))
        : null;
      const fresh = latest?.seq > 0 && Number.isFinite(age) && age <= Math.max(7000, interval * 3);
      const redisReady = !redisURL || !!hub.redis?.isReady;
      const ok = fresh && redisReady;
      res.status(ok ? 200 : 503).json({
        status: ok ? 'ok' : 'degraded',
        demo: { seq: latest?.seq || 0, lastBallAgeMs: age, fresh },
        redis: { configured: !!redisURL, ready: redisReady },
        ai: { configured: ai.enabled, circuitOpen: ai.metrics?.()?.circuitOpen || false },
      });
    } catch {
      res.status(503).json({ status: 'unavailable' });
    }
  });
  app.get(
    '/api/admin/diagnostics',
    auth,
    (req, _res, next) =>
      req.user.role === 'admin' ? next() : next(fail(403, 'Administrator access required.')),
    async (_req, res) => {
      const { rows } = await db.query(
        'SELECT status,COUNT(*)::int AS count FROM ai_jobs GROUP BY status',
      );
      res.json({
        connections: hub.count(),
        ai: {
          enabled: ai.enabled,
          model: ai.model,
          provider: ai.metrics?.(),
          jobs: Object.fromEntries(rows.map((r) => [r.status, r.count])),
        },
      });
    },
  );
  app.get('/api/status', (_req, res) =>
    res.json({
      ai: { enabled: ai.enabled, model: ai.model },
      simulator: 'always-live-demo',
      connections: hub.count(),
    }),
  );
  app.post('/api/auth/signup', rate('auth', 15, 60000), async (req, res) => {
    const { email, password, name } = req.body || {};
    if (
      !textInput(email, 3, 254) ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      !textInput(name, 2, 40) ||
      typeof password !== 'string' ||
      password.length < 8 ||
      password.length > 128
    )
      throw fail(
        400,
        'Enter a valid email, a name (2–40 characters), and a password (8–128 characters).',
      );
    const user = {
      id: randomUUID(),
      email: email.trim().toLowerCase(),
      name: name.trim(),
      password: await hashPassword(password),
      role: 'fan',
    };
    try {
      await db.query('INSERT INTO users(id,email,name,password,role) VALUES($1,$2,$3,$4,$5)', [
        user.id,
        user.email,
        user.name,
        user.password,
        user.role,
      ]);
    } catch (e) {
      if (e.code === '23505') throw fail(409, 'An account with this email already exists.');
      throw e;
    }
    res.status(201).json(await issueSession(db, user));
  });
  const dummyPassword = await hashPassword(randomUUID());
  app.post('/api/auth/login', rate('auth', 15, 60000), async (req, res) => {
    const { email, password } = req.body || {};
    if (!textInput(email, 3, 254) || typeof password !== 'string' || password.length > 128)
      throw fail(400, 'Email and password are required.');
    const {
      rows: [user],
    } = await db.query('SELECT * FROM users WHERE email=$1', [email.trim().toLowerCase()]);
    const valid = await verifyPassword(password, user?.password || dummyPassword);
    if (!user || !valid) throw fail(401, 'Email or password is incorrect.');
    res.json(await issueSession(db, user));
  });
  app.get('/api/auth/me', auth, (req, res) => res.json({ user: publicUser(req.user) }));
  app.post('/api/auth/logout', auth, async (req, res) => {
    await db.query('DELETE FROM sessions WHERE token=$1', [
      digest(req.headers.authorization.slice(7)),
    ]);
    res.json({ ok: true });
  });
  function matchJSON(m) {
    return {
      id: m.id,
      title: 'India vs Australia',
      format: 'T20',
      venue: 'Wankhede Stadium, Mumbai',
      series: 'Krikbuzz Exhibition Series',
      status: 'live',
      demo: true,
      teams: TEAMS,
      seq: m.seq,
      state: {
        ...m.state,
        predictionWindow: predictionWindow(m.state, m.last_over || m.state.deliveryOver || 0),
        overs: overs(m.state.legalBalls),
        runRate: m.state.legalBalls
          ? Number(((m.state.runs * 6) / m.state.legalBalls).toFixed(2))
          : 0,
      },
    };
  }
  app.get('/api/matches', async (_req, res) => {
    const { rows } = await db.query(
      'SELECT m.*,b.over_no AS last_over FROM matches m LEFT JOIN balls b ON b.match_id=m.id AND b.seq=m.seq ORDER BY m.id',
    );
    res.json({ matches: rows.map(matchJSON) });
  });
  app.get('/api/matches/:id', match, (req, res) => res.json(matchJSON(req.match)));
  app.get('/api/matches/:id/balls', match, async (req, res) => {
    const raw = req.query.since ?? '0';
    const since = Number(raw);
    if (typeof raw !== 'string' || !/^\d+$/.test(raw) || !Number.isSafeInteger(since))
      throw fail(400, 'since must be a non-negative integer');
    const { rows } = await db.query(
      'SELECT payload FROM balls WHERE match_id=$1 AND seq::bigint>$2::bigint ORDER BY seq',
      [req.params.id, since],
    );
    res.json({ balls: rows.map((r) => r.payload) });
  });
  app.post('/api/matches/:id/predictions', auth, match, async (req, res) => {
    const { innings, over, bucket } = req.body || {};
    if (
      !Number.isSafeInteger(innings) ||
      innings < 1 ||
      innings > 2147483647 ||
      !Number.isInteger(over) ||
      over < 1 ||
      over > 20 ||
      !['0-5', '6-10', '11+'].includes(bucket)
    )
      throw fail(400, 'Choose a valid innings, over (1–20), and bucket.');
    const prediction = await db.transaction(async (tx) => {
      const {
        rows: [m],
      } = await tx.query('SELECT * FROM matches WHERE id=$1 FOR UPDATE', [req.params.id]);
      const {
        rows: [last],
      } = await tx.query('SELECT over_no FROM balls WHERE match_id=$1 AND seq=$2', [
        req.params.id,
        m.seq,
      ]);
      const window = predictionWindow(m.state, last?.over_no || 0);
      if (innings !== window.innings || over !== window.over)
        throw fail(409, 'This over is locked. Predict the next available over.');
      const p = { id: randomUUID(), innings, over, bucket, points: null };
      try {
        await tx.query(
          'INSERT INTO predictions(id,match_id,user_id,innings,over_no,bucket) VALUES($1,$2,$3,$4,$5,$6)',
          [p.id, req.params.id, req.user.id, innings, over, bucket],
        );
      } catch (e) {
        if (e.code === '23505') throw fail(409, 'You have already predicted this over.');
        throw e;
      }
      return p;
    });
    res.status(201).json({ prediction });
  });
  app.get('/api/matches/:id/predictions', auth, match, async (req, res) => {
    const { rows } = await db.query(
      'SELECT id,innings,over_no AS over,bucket,points,actual,actual_runs AS "actualRuns",cancelled FROM predictions WHERE match_id=$1 AND user_id=$2 ORDER BY innings DESC,over_no DESC',
      [req.params.id, req.user.id],
    );
    res.json({
      predictions: rows.map((p) => ({
        ...p,
        status: p.cancelled ? 'cancelled' : p.points === null ? 'pending' : 'settled',
      })),
    });
  });
  app.get('/api/matches/:id/leaderboard', match, async (req, res) => {
    const { rows } = await db.query(
      'SELECT u.id,u.name,COALESCE(SUM(p.points),0)::int AS points,COUNT(*) FILTER (WHERE p.points=10)::int AS correct FROM predictions p JOIN users u ON u.id=p.user_id WHERE p.match_id=$1 GROUP BY u.id,u.name ORDER BY points DESC,correct DESC,u.name LIMIT 50',
      [req.params.id],
    );
    res.json({ leaderboard: rows.map((r, i) => ({ ...r, rank: i + 1 })) });
  });
  app.get('/api/matches/:id/chat', match, async (req, res) => {
    const { rows } = await db.query(
      'SELECT c.id,c.text,c.created_at AS "createdAt",u.name,u.id AS "userId" FROM chat c JOIN users u ON u.id=c.user_id WHERE c.match_id=$1 ORDER BY c.created_at DESC,c.id LIMIT 50',
      [req.params.id],
    );
    res.json({ messages: rows.reverse() });
  });
  app.post(
    '/api/matches/:id/chat',
    auth,
    match,
    rate('moderation', 12, 10000),
    async (req, res) => {
      const text = req.body?.text;
      if (!textInput(text, 1, 280))
        throw fail(400, 'Messages must be between 1 and 280 characters.');
      let allowed;
      try {
        allowed = await ai.moderate(text.trim());
      } catch {
        throw fail(503, 'Moderation is temporarily unavailable. Your message was not posted.');
      }
      if (!allowed) throw fail(422, 'Keep it sporting. This message was blocked by moderation.');
      const message = await db.transaction(async (tx) => {
        // Lock the user to make the sliding window exact across all replicas and matches.
        await tx.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [req.user.id]);
        const now = Date.now();
        const {
          rows: [count],
        } = await tx.query(
          'SELECT COUNT(*)::int AS n FROM chat WHERE user_id=$1 AND created_at>$2',
          [req.user.id, now - 10000],
        );
        if (count.n >= 5)
          throw fail(429, 'Five messages per 10 seconds. Give the chat a breather.');
        const message = {
          id: randomUUID(),
          text: text.trim(),
          createdAt: now,
          name: req.user.name,
          userId: req.user.id,
        };
        await tx.query(
          'INSERT INTO chat(id,match_id,user_id,text,created_at) VALUES($1,$2,$3,$4,$5)',
          [message.id, req.params.id, req.user.id, message.text, now],
        );
        return message;
      });
      await hub.publish(req.params.id, { type: 'chat', message });
      res.status(201).json({ message });
    },
  );
  app.post('/api/matches/:id/ask', auth, match, rate('ask', 10, 60000), async (req, res) => {
    const question = req.body?.question;
    if (!textInput(question, 3, 300))
      throw fail(400, 'Ask a question between 3 and 300 characters.');
    let intent,
      source = ai.enabled ? 'ai-assisted' : 'stored-data';
    try {
      intent = await ai.intent(question);
    } catch {
      intent = fallbackIntent(question);
      source = 'fallback';
    }
    // Read after AI classification so the answer is a fresh, consistent stored snapshot.
    const {
      rows: [m],
    } = await db.query(
      'SELECT m.*,b.over_no AS last_over FROM matches m LEFT JOIN balls b ON b.match_id=m.id AND b.seq=m.seq WHERE m.id=$1',
      [req.params.id],
    );
    const s = m.state;
    const batters = Object.values(s.batters);
    let answer;
    const top = batters.slice().sort((a, b) => b.runs - a.runs);
    switch (intent) {
      case 'top_scorer': {
        const leaders = top.filter((b) => b.runs === top[0]?.runs);
        answer = top.length
          ? `${leaders.map((b) => b.name).join(' and ')} ${leaders.length > 1 ? 'are joint top scorers' : 'is the top scorer'} in this innings with ${top[0].runs} runs${leaders.length > 1 ? ' each' : ` from ${top[0].balls} balls`}.`
          : 'No batter has faced a ball in this innings yet.';
        break;
      }
      case 'score':
        answer = `${TEAMS[s.batting].name} are ${s.runs}/${s.wickets} after ${overs(s.legalBalls)} overs in innings ${s.innings}.`;
        break;
      case 'run_rate':
        answer = `The current run rate is ${s.legalBalls ? ((s.runs * 6) / s.legalBalls).toFixed(2) : '0.00'} runs per over, based on ${s.legalBalls} legal deliveries.`;
        break;
      case 'wickets':
        answer = `${s.wickets} wickets have fallen in the current innings.`;
        break;
      case 'boundaries':
        answer = `The current innings has ${batters.reduce((n, b) => n + b.fours, 0)} fours and ${batters.reduce((n, b) => n + b.sixes, 0)} sixes.`;
        break;
      case 'last_ball': {
        const {
          rows: [last],
        } = await db.query('SELECT payload FROM balls WHERE match_id=$1 AND seq=$2', [
          req.params.id,
          m.seq,
        ]);
        answer = last ? last.payload.commentary : 'No deliveries have been recorded yet.';
        break;
      }
      case 'prediction':
        answer =
          'Predict the next unopened over: 10 points for the correct runs bucket, 3 for an adjacent bucket. Predictions lock on the first delivery, including extras.';
        break;
      default:
        answer =
          'I can answer from this match’s stored score, batters, boundaries and deliveries. I don’t have enough data to answer that question. Try “Who is the top scorer?”';
    }
    res.json({ answer, source, asOfSeq: m.seq, innings: s.innings });
  });
  app.get('/api/matches/:id/summaries', match, async (req, res) => {
    const { rows } = await db.query(
      'SELECT payload FROM summaries WHERE match_id=$1 ORDER BY innings DESC LIMIT 10',
      [req.params.id],
    );
    res.json({ summaries: rows.map((r) => r.payload) });
  });
  app.post(
    '/api/matches/:id/simulate',
    auth,
    (req, _res, next) =>
      req.user.role === 'admin' ? next() : next(fail(403, 'Administrator access required.')),
    match,
    async (req, res) => {
      res.json({ ball: await engine.simulate(req.params.id, true) });
    },
  );
  app.use('/api', (_req, _res, next) => next(fail(404, 'Endpoint not found')));
  if (existsSync(resolve('dist/index.html'))) {
    app.use(
      express.static(resolve('dist'), {
        maxAge: '1h',
        setHeaders(res, path) {
          if (path.endsWith('sw.js') || path.endsWith('index.html'))
            res.set('Cache-Control', 'no-cache');
        },
      }),
    );
    app.get('/{*path}', (_req, res) => res.sendFile(resolve('dist/index.html')));
  }
  app.use((err, _req, res, _next) => {
    const status = err.status || (err.type === 'entity.parse.failed' ? 400 : 500);
    if (status >= 500) console.error(err.message);
    res.status(status).json({
      error:
        err.type === 'entity.parse.failed'
          ? 'Request body must be valid JSON.'
          : status >= 500 && !err.expose
            ? 'Service temporarily unavailable. Please try again.'
            : err.message,
    });
  });
  return {
    app,
    server,
    engine,
    hub,
    async close() {
      await engine.close();
      await hub.close();
      await new Promise((r) => server.close(r));
    },
  };
}
