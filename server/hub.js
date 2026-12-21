import { setImmediate as yieldLoop } from 'node:timers/promises';
import { WebSocketServer, WebSocket } from 'ws';
import { createClient } from 'redis';
import { randomUUID } from 'node:crypto';
export async function createHub(server, db, redisURL) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  let pub, sub;
  const origin = randomUUID();
  let upgrades = 0;
  const perIP = new Map();
  const maxSockets = Number(process.env.WS_MAX_CONNECTIONS || 10000);
  const maxPerIP = Number(process.env.WS_MAX_PER_IP || 200);
  const reads = new Map();
  function replayBatch(matchId, seq) {
    const key = `${matchId}:${seq}`;
    if (reads.has(key)) return reads.get(key);
    const read = db
      .query('SELECT payload FROM balls WHERE match_id=$1 AND seq>$2 ORDER BY seq LIMIT 500', [
        matchId,
        seq,
      ])
      .then(({ rows }) =>
        rows.map(({ payload }) => ({
          payload,
          encoded: JSON.stringify({ ...payload, replay: true }),
        })),
      );
    reads.set(key, read);
    void read.finally(() => reads.delete(key)).catch(() => {});
    return read;
  }
  const safeSend = (ws, message, encoded) => {
    if (ws.readyState !== WebSocket.OPEN) return false;
    if (ws.bufferedAmount > 1024 * 1024) {
      ws.close(1013, 'Slow connection. Reconnect with your last sequence.');
      return false;
    }
    ws.send(encoded || JSON.stringify(message));
    return true;
  };
  async function pump(ws) {
    if (ws.pumping || ws.readyState !== WebSocket.OPEN) return;
    ws.pumping = true;
    try {
      do {
        ws.dirty = false;
        let rows;
        do {
          rows = await replayBatch(ws.matchId, ws.seq);
          for (const { payload, encoded } of rows) {
            if (!safeSend(ws, payload, encoded)) return;
            ws.seq = payload.seq;
          }
          if (rows.length === 500) await yieldLoop();
        } while (rows.length === 500 && ws.readyState === WebSocket.OPEN);
      } while (ws.dirty && ws.readyState === WebSocket.OPEN);
      safeSend(ws, { type: 'replay_complete', seq: ws.seq });
    } catch {
      ws.close(1011, 'Replay unavailable. Please reconnect.');
    } finally {
      ws.pumping = false;
    }
  }
  function broadcast(matchId, message) {
    const encoded = JSON.stringify(message);
    for (const ws of wss.clients) {
      if (ws.matchId !== matchId) continue;
      if (message.type === 'ball') {
        if (message.seq <= ws.seq) continue;
        if (!ws.pumping && message.seq === ws.seq + 1) {
          if (safeSend(ws, message, encoded)) ws.seq = message.seq;
        } else {
          ws.dirty = true;
          void pump(ws);
        }
      } else safeSend(ws, message, encoded);
    }
  }
  if (redisURL) {
    pub = createClient({
      url: redisURL,
      disableOfflineQueue: true,
      socket: { connectTimeout: 3000 },
    });
    sub = pub.duplicate();
    pub.on('error', () =>
      console.error('Redis publisher unavailable; ball recovery uses PostgreSQL.'),
    );
    sub.on('error', () =>
      console.error('Redis subscriber unavailable; ball recovery uses PostgreSQL.'),
    );
    await Promise.all([pub.connect(), sub.connect()]);
    await sub.subscribe('krikbuzz:events', (raw) => {
      try {
        const event = JSON.parse(raw);
        if (event.origin !== origin) broadcast(event.matchId, event.message);
      } catch {}
    });
  }
  const publish = async (matchId, message) => {
    // Local delivery never waits for Redis. Duplicate events are harmless for balls.
    broadcast(matchId, message);
    if (pub?.isReady)
      void pub
        .publish('krikbuzz:events', JSON.stringify({ matchId, message, origin }))
        .catch(() => {});
  };
  server.on('upgrade', async (req, socket, head) => {
    // Do not trust arbitrary forwarded addresses. The reverse proxy may impose a stricter edge limit.
    const ip = socket.remoteAddress || 'unknown';
    if (upgrades >= 64 || wss.clients.size >= maxSockets || (perIP.get(ip) || 0) >= maxPerIP) {
      socket.end('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n');
      return;
    }
    upgrades++;
    let reserved = false;
    const deadline = setTimeout(() => socket.destroy(), 5000);
    deadline.unref();
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname !== '/ws') {
        socket.destroy();
        return;
      }
      const matchId = url.searchParams.get('matchId') || 'demo';
      const raw = url.searchParams.get('since') || '0';
      const since = Number(raw);
      if (!/^\d{1,10}$/.test(raw) || matchId.length > 80 || since > 2147483647) {
        socket.destroy();
        return;
      }
      if (
        req.headers.origin &&
        process.env.PUBLIC_ORIGIN &&
        req.headers.origin !== process.env.PUBLIC_ORIGIN
      ) {
        socket.destroy();
        return;
      }
      const { rows } = await db.query('SELECT seq FROM matches WHERE id=$1', [matchId]);
      if (
        !/^\d+$/.test(raw) ||
        !Number.isSafeInteger(since) ||
        !rows[0] ||
        since > rows[0].seq ||
        wss.clients.size >= maxSockets ||
        (perIP.get(ip) || 0) >= maxPerIP
      ) {
        socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      if (socket.destroyed) return;
      perIP.set(ip, (perIP.get(ip) || 0) + 1);
      reserved = true;
      wss.handleUpgrade(req, socket, head, (ws) => {
        reserved = false;
        ws.on('close', () => {
          const n = (perIP.get(ip) || 1) - 1;
          if (n) perIP.set(ip, n);
          else perIP.delete(ip);
        });
        ws.on('message', () =>
          ws.close(1008, 'Read-only socket. Use authenticated HTTP endpoints.'),
        );
        ws.matchId = matchId;
        ws.seq = since;
        ws.alive = true;
        ws.on('pong', () => {
          ws.alive = true;
        });
        ws.on('error', () => {});
        safeSend(ws, { type: 'connected', matchId, latestSeq: rows[0].seq });
        void pump(ws);
      });
    } catch {
      socket.destroy();
    } finally {
      clearTimeout(deadline);
      upgrades--;
      if (reserved) {
        const n = (perIP.get(ip) || 1) - 1;
        if (n) perIP.set(ip, n);
        else perIP.delete(ip);
      }
    }
  });
  // PostgreSQL is the durable event log. This heals lost pub/sub events and process crashes after commit.
  let recovering = false;
  const recovery = setInterval(async () => {
    if (recovering) return;
    recovering = true;
    try {
      const { rows } = await db.query('SELECT id,seq FROM matches');
      for (const ws of wss.clients)
        if (rows.some((m) => m.id === ws.matchId && m.seq > ws.seq)) {
          ws.dirty = true;
          void pump(ws);
        }
    } catch {
    } finally {
      recovering = false;
    }
  }, 500);
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) {
        ws.terminate();
        continue;
      }
      ws.alive = false;
      ws.ping();
    }
  }, 20000);
  recovery.unref();
  heartbeat.unref();
  return {
    publish,
    count: () => wss.clients.size,
    redis: pub,
    async close() {
      clearInterval(recovery);
      clearInterval(heartbeat);
      for (const ws of wss.clients) ws.terminate();
      await new Promise((r) => wss.close(r));
      for (const client of [pub, sub]) if (client?.isOpen) client.destroy();
    },
  };
}
