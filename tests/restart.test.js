import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { testDB } from './helpers.js';
import { createApp } from '../server/app.js';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
test('50 concurrent fans replay correctly after server shutdown and restart', async (t) => {
  const db = await testDB({ embedded: true });
  let runtime;
  const sockets = [];
  const ai = {
    enabled: false,
    commentary: async () => ({ text: 'Stored test delivery', source: 'template' }),
  };
  const boot = async () => {
    runtime = await createApp({ db, ai, simulate: false, seedCount: 0 });
    runtime.server.listen(0, '127.0.0.1');
    await once(runtime.server, 'listening');
    return `ws://127.0.0.1:${runtime.server.address().port}/ws?matchId=demo`;
  };
  t.after(async () => {
    sockets.forEach((ws) => ws.terminate());
    await runtime.close();
    await db.close();
  });
  const open = async (url, seq) => {
    const ws = new WebSocket(`${url}&since=${seq}`);
    sockets.push(ws);
    const seen = [];
    ws.on('message', (raw) => {
      const message = JSON.parse(raw);
      if (message.type === 'ball') seen.push(message.seq);
    });
    await once(ws, 'open');
    return { ws, seen };
  };
  let url = await boot();
  const fans = await Promise.all(Array.from({ length: 50 }, () => open(url, 0)));
  await runtime.engine.simulate('demo', true, { runs: 1 });
  // The requirement is one second; a fixed 30ms only measured how busy the machine was.
  for (let i = 0; i < 100 && !fans.every((f) => f.seen.length); i++) await wait(10);
  assert.ok(fans.every((f) => f.seen[0] === 1));
  await runtime.close();
  url = await boot();
  for (let i = 0; i < 5; i++) await runtime.engine.simulate('demo', true, { runs: 2 });
  const recovered = await Promise.all(fans.map((f) => open(url, f.seen.at(-1))));
  await runtime.engine.simulate('demo', true, { runs: 4 });
  const end = Date.now() + 3000;
  while (recovered.some((f) => f.seen.at(-1) !== 7) && Date.now() < end) await wait(10);
  assert.ok(recovered.every((f) => JSON.stringify(f.seen) === JSON.stringify([2, 3, 4, 5, 6, 7])));
});
