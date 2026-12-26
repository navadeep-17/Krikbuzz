import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocketServer, WebSocket } from 'ws';
import { createClient } from 'redis';
import { log } from './log.js';

const CHANNEL = 'krikbuzz:events';
const REPLAY_BATCH = 250;
const MAX_BUFFERED = 1024 * 1024; // A live consumer this far behind should replay instead.
const REPLAY_STALL_MS = 30000;

/** Address to rate limit on. Behind the platform's proxy only its own appended hop is trusted. */
export function clientAddress(req) {
  const proxied =
    process.env.TRUST_PROXY === 'true' ||
    (process.env.TRUST_PROXY !== 'false' && process.env.NODE_ENV === 'production');
  const forwarded =
    proxied &&
    String(req.headers['x-forwarded-for'] || '')
      .split(',')
      .at(-1)
      .trim();
  return forwarded || req.socket.remoteAddress || 'unknown';
}

export async function createHub(server, db, redisURL) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  const origin = randomUUID();
  const rooms = new Map(); // matchId -> Set of sockets
  const perIP = new Map();
  const reads = new Map();
  // `onRemote` lets the app react to events that another replica produced.
  const hub = { onRemote: null };
  const maxSockets = Number(process.env.WS_MAX_CONNECTIONS || 10000);
  const maxPerIP = Number(process.env.WS_MAX_PER_IP || 1000);
  const counters = { replayed: 0, slowConsumers: 0, resumes: 0, healed: 0 };
  let pub,
    sub,
    upgrades = 0,
    closing = false;

  // Fans who dropped together usually share a cursor, so their catch-up shares one query and
  // one serialisation. PostgreSQL hands over JSON text; nothing is parsed and re-encoded.
  function replayBatch(matchId, seq) {
    const key = `${matchId}:${seq}`;
    if (reads.has(key)) return reads.get(key);
    const read = db
      .query(
        `SELECT seq,payload::text AS payload FROM balls WHERE match_id=$1 AND seq>$2 ORDER BY seq LIMIT ${REPLAY_BATCH}`,
        [matchId, seq],
      )
      .then(({ rows }) =>
        rows.map((row) => ({
          seq: row.seq,
          encoded: `${row.payload.slice(0, -1)},"replay":true}`,
        })),
      );
    reads.set(key, read);
    void read.finally(() => reads.delete(key)).catch(() => {});
    return read;
  }

  function send(ws, encoded) {
    if (ws.readyState !== WebSocket.OPEN) return false;
    if (ws.bufferedAmount > MAX_BUFFERED && !ws.pumping) {
      counters.slowConsumers++;
      ws.close(1013, 'Slow connection. Reconnect with your last sequence.');
      return false;
    }
    ws.send(encoded);
    return true;
  }

  // Wait until the batch has left this process before reading the next one. Catch-up speed is
  // then set by the fan's network, not by how fast PostgreSQL can fill our memory.
  function flushed(ws) {
    if (!ws.bufferedAmount) return Promise.resolve(true);
    return new Promise((resolve) => {
      const started = Date.now();
      const timer = setInterval(() => {
        if (ws.readyState !== WebSocket.OPEN) finish(false);
        else if (ws.bufferedAmount < 64 * 1024) finish(true);
        else if (Date.now() - started > REPLAY_STALL_MS) {
          counters.slowConsumers++;
          ws.close(1013, 'Replay stalled. Reconnect with your last sequence.');
          finish(false);
        }
      }, 10);
      const finish = (ok) => {
        clearInterval(timer);
        resolve(ok);
      };
    });
  }

  /**
   * The only path that sends history. While it runs, live balls merely mark the socket dirty,
   * so nothing can overtake a missed delivery. There is no await between the last dirty check
   * and leaving the pump, hence no gap for a ball to fall into.
   */
  async function pump(ws) {
    if (ws.pumping || ws.readyState !== WebSocket.OPEN) return;
    ws.pumping = true;
    try {
      do {
        ws.dirty = false;
        let rows;
        do {
          rows = await replayBatch(ws.matchId, ws.seq);
          for (const row of rows) {
            if (!send(ws, row.encoded)) return;
            ws.seq = row.seq;
          }
          counters.replayed += rows.length;
          if (rows.length === REPLAY_BATCH && !(await flushed(ws))) return;
        } while (rows.length === REPLAY_BATCH && ws.readyState === WebSocket.OPEN);
      } while (ws.dirty && ws.readyState === WebSocket.OPEN);
      // Announce the end of a catch-up once. Repairing a lost notification later is routine, and
      // announcing that too would make every fan refetch everything on every ball.
      if (!ws.synced) {
        ws.synced = true;
        send(ws, JSON.stringify({ type: 'replay_complete', seq: ws.seq }));
      }
    } catch (error) {
      log.warn('Replay failed', { error: error.message });
      ws.close(1011, 'Replay unavailable. Please reconnect.');
    } finally {
      ws.pumping = false;
    }
  }

  function broadcast(matchId, message) {
    const room = matchId ? rooms.get(matchId) : wss.clients;
    if (!room?.size) return;
    const encoded = JSON.stringify(message);
    for (const ws of room) {
      if (message.type !== 'ball') {
        send(ws, encoded);
        continue;
      }
      if (message.seq <= ws.seq) continue;
      if (!ws.pumping && message.seq === ws.seq + 1) {
        if (send(ws, encoded)) ws.seq = message.seq;
      } else {
        ws.dirty = true;
        void pump(ws);
      }
    }
  }

  // Redis is an accelerator between replicas, never a dependency: start without it, keep
  // running if it drops, and let it rejoin whenever it returns.
  if (redisURL) {
    pub = createClient({
      url: redisURL,
      disableOfflineQueue: true,
      socket: {
        connectTimeout: 3000,
        reconnectStrategy: (retries) =>
          Math.min(100 * 2 ** Math.min(retries, 6), 5000) + Math.random() * 200,
      },
    });
    sub = pub.duplicate({ disableOfflineQueue: false });
    let interrupted = false;
    pub.on('error', (error) =>
      log.warn('Redis publisher unavailable', { error: error.code || error.message }),
    );
    sub.on('error', (error) => {
      interrupted = true;
      log.warn('Redis subscriber unavailable', { error: error.code || error.message });
    });
    sub.on('ready', () => {
      // Balls heal from PostgreSQL. Chat and standings sent during the gap did not reach us,
      // so ask connected clients to refetch them.
      if (interrupted) broadcast(null, { type: 'resync' });
      interrupted = false;
    });
    const connected = Promise.all([
      pub.connect(),
      sub.connect().then(() =>
        sub.subscribe(CHANNEL, (raw) => {
          try {
            const event = JSON.parse(raw);
            if (event.origin === origin) return;
            hub.onRemote?.(event.matchId, event.message);
            broadcast(event.matchId, event.message);
          } catch {
            log.warn('Ignored a malformed pub/sub event');
          }
        }),
      ),
    ]).then(() => true);
    connected.catch(() => {});
    const ready = await Promise.race([connected.catch(() => false), delay(3000, false)]);
    if (!ready) log.warn('Starting without Redis; it will be used once reachable');
  }

  const publish = async (matchId, message) => {
    // Local fans never wait for Redis. A ball that arrives twice is ignored by its sequence.
    broadcast(matchId, message);
    if (pub?.isReady)
      void pub.publish(CHANNEL, JSON.stringify({ matchId, message, origin })).catch(() => {});
  };

  const reject = (socket, status) =>
    socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  const releaseIP = (ip) => {
    const n = (perIP.get(ip) || 1) - 1;
    if (n) perIP.set(ip, n);
    else perIP.delete(ip);
  };

  server.on('upgrade', async (req, socket, head) => {
    socket.on('error', () => {});
    const ip = clientAddress(req);
    if (closing) return reject(socket, '503 Service Unavailable');
    if (upgrades >= 512 || wss.clients.size >= maxSockets || (perIP.get(ip) || 0) >= maxPerIP)
      return reject(socket, '429 Too Many Requests');
    upgrades++;
    perIP.set(ip, (perIP.get(ip) || 0) + 1);
    let accepted = false;
    const deadline = setTimeout(() => socket.destroy(), 5000);
    deadline.unref();
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname !== '/ws') return reject(socket, '404 Not Found');
      const allowed = process.env.PUBLIC_ORIGIN;
      if (req.headers.origin && allowed && req.headers.origin !== allowed)
        return reject(socket, '403 Forbidden');
      const matchId = url.searchParams.get('matchId') || 'demo';
      const raw = url.searchParams.get('since');
      if (matchId.length > 80 || (raw !== null && !/^\d{1,10}$/.test(raw)))
        return reject(socket, '400 Bad Request');
      const { rows } = await db.query('SELECT seq FROM matches WHERE id=$1', [matchId]);
      // No cursor means "from now": only an explicit since=0 asks for the whole log.
      const since = raw === null ? rows[0]?.seq : Number(raw);
      if (!rows[0] || since > rows[0].seq) return reject(socket, '400 Bad Request');
      if (socket.destroyed || closing) return;
      wss.handleUpgrade(req, socket, head, (ws) => {
        accepted = true;
        Object.assign(ws, { matchId, seq: since, alive: true, pumping: false, dirty: false });
        if (!rooms.has(matchId)) rooms.set(matchId, new Set());
        rooms.get(matchId).add(ws);
        if (since < rows[0].seq) counters.resumes++;
        ws.on('close', () => {
          releaseIP(ip);
          const room = rooms.get(matchId);
          room?.delete(ws);
          if (room && !room.size) rooms.delete(matchId);
        });
        ws.on('pong', () => (ws.alive = true));
        ws.on('error', () => {});
        ws.on('message', () =>
          ws.close(1008, 'Read-only socket. Use authenticated HTTP endpoints.'),
        );
        send(ws, JSON.stringify({ type: 'connected', matchId, latestSeq: rows[0].seq }));
        void pump(ws);
      });
    } catch (error) {
      log.warn('WebSocket upgrade failed', { error: error.message });
      reject(socket, '503 Service Unavailable');
    } finally {
      clearTimeout(deadline);
      upgrades--;
      if (!accepted) releaseIP(ip);
    }
  });

  // PostgreSQL is the durable event log. This heals anything pub/sub lost, including a
  // process that committed a ball and died before announcing it.
  let recovering = false;
  const recovery = setInterval(async () => {
    if (recovering || !wss.clients.size) return;
    recovering = true;
    try {
      const { rows } = await db.query('SELECT id,seq FROM matches WHERE id=ANY($1)', [
        [...rooms.keys()],
      ]);
      for (const { id, seq } of rows)
        for (const ws of rooms.get(id) || [])
          if (seq > ws.seq) {
            counters.healed++;
            ws.dirty = true;
            void pump(ws);
          }
    } catch (error) {
      log.warn('Recovery poll failed', { error: error.message });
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

  return Object.assign(hub, {
    publish,
    count: () => wss.clients.size,
    metrics: () => ({ connections: wss.clients.size, ...counters }),
    redis: pub,
    async close() {
      closing = true;
      clearInterval(recovery);
      clearInterval(heartbeat);
      // 1012 tells clients this is a restart, so they reconnect with their cursor at once.
      for (const ws of wss.clients) ws.close(1012, 'Server restarting');
      const deadline = Date.now() + 500;
      while (wss.clients.size && Date.now() < deadline) await delay(20);
      for (const ws of wss.clients) ws.terminate();
      await new Promise((resolve) => wss.close(resolve));
      for (const client of [pub, sub]) if (client?.isOpen) client.destroy();
    },
  });
}
