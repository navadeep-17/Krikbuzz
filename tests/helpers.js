import net from 'node:net';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { WebSocket } from 'ws';
import { PGlite } from '@electric-sql/pglite';
import { migrate, openDB } from '../server/db.js';
export async function testDB({ embedded = false } = {}) {
  if (process.env.TEST_DATABASE_URL && !embedded) return openDB(process.env.TEST_DATABASE_URL);
  const pg = new PGlite();
  let queue = Promise.resolve();
  const serial = (fn) => {
    const p = queue.then(fn);
    queue = p.catch(() => {});
    return p;
  };
  const db = {
    query: (sql, args) => serial(() => pg.query(sql, args)),
    transaction: (fn) => serial(() => pg.transaction((tx) => fn(tx))),
    close: () => serial(() => pg.close()),
  };
  await migrate(db);
  return db;
}

const adminURL = process.env.TEST_DATABASE_URL;
/** Real infrastructure is optional locally and always present in CI. */
export const hasInfrastructure = Boolean(adminURL && process.env.TEST_REDIS_URL);

/** A private PostgreSQL database per test file, so files can run in parallel. */
export async function scratchDatabase(t) {
  const name = `kb_${randomBytes(6).toString('hex')}`;
  const run = async (sql) => {
    const client = new pg.Client({ connectionString: adminURL });
    await client.connect();
    await client.query(sql);
    await client.end();
  };
  await run(`CREATE DATABASE ${name}`);
  t.after(() => run(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`));
  const url = new URL(adminURL);
  url.pathname = `/${name}`;
  return url.toString();
}

/** A TCP proxy that can be cut, standing in for a dependency outage. */
export async function faultProxy(target) {
  const { hostname, port } = new URL(target);
  const pairs = new Set();
  let up = true;
  const server = net.createServer((client) => {
    if (!up) return client.destroy();
    const upstream = net.connect(Number(port), hostname);
    const pair = [client, upstream];
    pairs.add(pair);
    for (const [from, to] of [pair, [upstream, client]]) {
      from.on('error', () => to.destroy());
      from.on('close', () => {
        to.destroy();
        pairs.delete(pair);
      });
      from.pipe(to);
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = new URL(target);
  url.hostname = '127.0.0.1';
  url.port = String(server.address().port);
  return {
    url: url.toString(),
    cut() {
      up = false;
      for (const pair of pairs) pair.forEach((socket) => socket.destroy());
    },
    restore: () => (up = true),
    async close() {
      this.cut();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

export async function until(check, ms = 8000, what = 'condition') {
  const deadline = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
}

/** A fan: records every ball sequence and reconnects with its cursor when dropped. */
export function fan(base, since, { reconnect = false, matchId = 'demo' } = {}) {
  const state = { seen: [], events: [], codes: [], seq: since, ws: null, stopped: false };
  const connect = () => {
    const ws = new WebSocket(`${base()}/ws?matchId=${matchId}&since=${state.seq}`);
    state.ws = ws;
    ws.on('message', (raw) => {
      const message = JSON.parse(raw);
      if (message.type === 'ball') {
        state.seen.push(message.seq);
        state.seq = message.seq;
      } else state.events.push(message);
    });
    ws.on('error', () => {});
    ws.on('close', (code) => {
      state.codes.push(code);
      if (reconnect && !state.stopped) setTimeout(connect, 150);
    });
  };
  state.stop = () => {
    state.stopped = true;
    state.ws.terminate();
  };
  connect();
  return state;
}
export const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
