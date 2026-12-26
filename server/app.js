import { createServer } from 'node:http';
import express from 'express';
import { createAI, createTemplateStore } from './ai.js';
import { createRedisBudget } from './ai-budget.js';
import { createEngine } from './engine.js';
import { createHub } from './hub.js';
import { startMaintenance } from './maintenance.js';
import { createGuards, errorHandler, fail, securityHeaders } from './middleware.js';
import { publicName } from './names.js';
import { createProvider } from './provider.js';
import { createPush } from './push.js';
import { authRoutes } from './routes/auth.js';
import { matchRoutes } from './routes/matches.js';
import { opsRoutes } from './routes/ops.js';
import { predictionRoutes } from './routes/predictions.js';
import { pushRoutes } from './routes/push.js';
import { socialRoutes } from './routes/social.js';
import { createStandings } from './standings.js';
import { serveClient } from './static.js';

// "At least one delivery every three seconds" leaves no room for timer jitter at 3000.
const MAX_INTERVAL_MS = 2900;

export async function createApp({
  db,
  ai,
  redisURL = process.env.REDIS_URL,
  simulate = true,
  seedCount = 42,
  interval = Number(process.env.SIM_INTERVAL_MS || 2500),
  random,
  pushSend,
} = {}) {
  if (!Number.isFinite(interval) || interval < 100)
    throw new Error('SIM_INTERVAL_MS must be a number of at least 100 milliseconds.');
  interval = Math.min(interval, MAX_INTERVAL_MS);

  const app = express();
  const server = createServer(app);
  app.disable('x-powered-by');
  // The host terminates TLS one hop away. Never trust a longer X-Forwarded-For chain.
  if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);
  app.use(securityHeaders);
  app.use(express.json({ limit: '8kb' }));
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  const hub = await createHub(server, db, redisURL);
  ai ??= createAI({
    provider: createProvider({ budget: redisURL ? createRedisBudget(hub.redis) : undefined }),
  });
  await ai.useStore?.(createTemplateStore(db));
  const standings = createStandings(db, publicName);
  hub.onRemote = (matchId, message) => {
    if (message.type === 'leaderboard') standings.invalidate(matchId);
  };
  const push = await createPush(db, { send: pushSend });
  const engine = createEngine(db, hub, ai, { interval, random, standings, push });
  await engine.seed(seedCount);
  if (simulate) engine.start();
  push.start();
  const stopMaintenance = startMaintenance(db);

  const guards = createGuards(db, hub);
  const deps = { db, hub, ai, engine, standings, push, guards, interval, redisURL };
  const ops = opsRoutes(deps);
  app.use('/api', ops.router);
  app.use('/api/auth', await authRoutes(deps));
  app.use(
    '/api/matches',
    guards.rate('reads', Number(process.env.RATE_READS_PER_MINUTE || 1200), 60000),
    matchRoutes(deps),
    predictionRoutes(deps),
    socialRoutes(deps),
  );
  app.use('/api', pushRoutes(deps));
  app.use('/api', (_req, _res, next) => next(fail(404, 'Endpoint not found')));
  serveClient(app);
  app.use(errorHandler);

  return {
    app,
    server,
    engine,
    hub,
    push,
    async close() {
      // Stop producing, then drain: sockets are told to reconnect, requests may finish.
      stopMaintenance();
      ops.close();
      await engine.close();
      await push.close();
      await hub.close();
      const closed = new Promise((resolve) => server.close(resolve));
      server.closeIdleConnections();
      const force = setTimeout(() => server.closeAllConnections(), 3000);
      await closed;
      clearTimeout(force);
    },
  };
}
