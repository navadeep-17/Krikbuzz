import { monitorEventLoopDelay } from 'node:perf_hooks';
import express from 'express';

export function opsRoutes({ db, hub, ai, push, guards, interval, redisURL }) {
  const router = express.Router();
  const { auth, admin } = guards;
  const loop = monitorEventLoopDelay({ resolution: 20 });
  loop.enable();

  router.get('/health', async (_req, res) => {
    try {
      await db.query('SELECT 1');
      res.json({ status: 'ok' });
    } catch {
      res.status(503).json({ status: 'unavailable' });
    }
  });

  // Separate from the liveness contract: this one notices a stalled simulator. Redis being
  // away is reported but does not fail readiness, because the service keeps working without it.
  router.get('/readiness', async (_req, res) => {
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
      const metrics = ai.metrics?.();
      res.status(fresh ? 200 : 503).json({
        status: fresh ? 'ok' : 'degraded',
        demo: { seq: latest?.seq || 0, lastBallAgeMs: age, fresh },
        redis: { configured: !!redisURL, ready: !redisURL || !!hub.redis?.isReady },
        ai: { configured: ai.enabled, circuitOpen: metrics?.circuitOpen || false },
      });
    } catch {
      res.status(503).json({ status: 'unavailable' });
    }
  });

  router.get('/status', (_req, res) =>
    res.json({
      ai: { enabled: ai.enabled, model: ai.model },
      simulator: 'always-live-demo',
      connections: hub.count(),
    }),
  );

  router.get('/admin/diagnostics', auth, admin, async (_req, res) => {
    const [{ rows: jobs }, { rows: sizes }] = await Promise.all([
      db.query('SELECT status,COUNT(*)::int AS count FROM ai_jobs GROUP BY status'),
      db.query("SELECT pg_total_relation_size('balls')::bigint AS balls"),
    ]);
    const memory = process.memoryUsage();
    res.json({
      connections: hub.count(),
      realtime: hub.metrics?.(),
      process: {
        uptimeSeconds: Math.round(process.uptime()),
        rssBytes: memory.rss,
        heapUsedBytes: memory.heapUsed,
        eventLoopDelayMs: {
          p50: Number((loop.percentile(50) / 1e6).toFixed(1)),
          p99: Number((loop.percentile(99) / 1e6).toFixed(1)),
        },
      },
      database: { pool: db.stats?.() || null, ballsBytes: Number(sizes[0].balls) },
      push: push?.metrics() || null,
      ai: {
        enabled: ai.enabled,
        model: ai.model,
        provider: ai.metrics?.(),
        jobs: Object.fromEntries(jobs.map((r) => [r.status, r.count])),
      },
    });
  });
  return { router, close: () => loop.disable() };
}
